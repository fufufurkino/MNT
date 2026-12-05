// 検証スクリプト: docs/method.md の式を、core.js とは別に書き直して実装し、core.js の出力と一致するかを確かめる。
// 実行: npm install && node tests/verify.js
//   辞書(SudachiDict。tests/sudachi.js が取得して .cache/ に置く)を読み込んで、形態素の観点も含めて検証します。辞書が読めなければ、形態素の観点を除いて検証します。
// 入力として信頼している部分: 形態素解析の結果(Sudachi)と、各特徴量の値・並びそのもの。検証するのは、それらから距離・重み・点数が文書の式どおりに決まることです。
const fs = require("fs"), path = require("path");
global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../public/core.js"), "utf8"));
const S = global.Stylo;
let fails = 0, total = 0;
const ok = (name, a, b, tol = 1e-9) => { total++; const nul = (x) => x == null || Number.isNaN(x); const good = (nul(a) && nul(b)) || (a === b) || Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)); if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + name + "  実装=" + a + "  再計算=" + b); };

// ---------- 再実装(docs/method.md) ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const offdiag = (D) => { const o = []; for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) o.push(D[i][j]); return o; };
const norm = (t) => t.replace(/\s+/g, "");
function zRef(F) { // 3.1: z行列と距離行列
  const m = F.length, nf = F[0] ? F[0].length : 0, mu = [], sd = [];
  for (let j = 0; j < nf; j++) { let a = 0; for (const r of F) a += r[j]; a /= m; let v = 0; for (const r of F) v += (r[j] - a) ** 2; mu.push(a); sd.push(Math.sqrt(v / m)); }
  const use = []; for (let j = 0; j < nf; j++) if (sd[j] > 1e-9) use.push(j);
  const Z = F.map((r) => use.map((j) => (r[j] - mu[j]) / sd[j]));
  const D = Z.map((a) => Z.map((b) => (use.length ? a.reduce((t, v, k) => t + Math.abs(v - b[k]), 0) / use.length : 0)));
  return { Z, D };
}
const topK = (maps, K) => { const all = new Map(); maps.forEach((c) => { for (const [g, v] of c) all.set(g, (all.get(g) || 0) + v); }); return [...all.entries()].sort((a, b) => b[1] - a[1]).slice(0, K).map((e) => e[0]); }; // 同数は先に出た順
function gramRef(texts) { // 3.2 助詞・語尾
  const P = texts.map((t) => { const s = norm(t), c = new Map(); for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= s.length; i++) { const g = s.slice(i, i + n); if (/^[ぁ-ゟ、。！？ー]+$/.test(g)) c.set(g, (c.get(g) || 0) + 1); } let tot = 0; for (const [g, v] of c) if (g.length === 1) tot += v; return { c, tot: tot || 1 }; });
  const feats = topK(P.map((p) => p.c), 300);
  return zRef(P.map((p) => feats.map((g) => (p.c.get(g) || 0) / p.tot)));
}
function seqRef(seqs, orders, K) { // 3.2 並び
  const P = seqs.map((s) => { const c = new Map(), tot = {}; for (const n of orders) { tot[n] = Math.max(s.length - n + 1, 1); for (let i = 0; i + n <= s.length; i++) { const g = n + "\u0001" + s.slice(i, i + n).join("|"); c.set(g, (c.get(g) || 0) + 1); } } return { c, tot }; });
  const feats = topK(P.map((p) => p.c), K);
  return zRef(P.map((p) => feats.map((g) => (p.c.get(g) || 0) / p.tot[+g.split("\u0001")[0]])));
}
const numRef = (objs) => { const names = Object.keys(objs[0]); return zRef(objs.map((o) => names.map((n) => (n.includes("/千字") ? Math.log1p(o[n]) : o[n])))); };
const BASE = ["助詞・語尾", "句読点", "改行・レイアウト", "表記ゆれ", "文字種・記号", "文の書き方", "敬体の使い分け", "文長リズム", "文頭・接続・副詞", "誤用・口語・定型", "字面・文字種の並び", "論述の表現", "論述の順序", "人称・言い切り", "立場・評価の語"];
const MORPH = ["品詞の構成", "品詞の並び", "機能語の並び", "語彙の豊富さ", "読点と文節", "拍のリズム", "呼称・敬称", "評価語の結びつき"];
const ARTF = ["記事の構造", "タイトル・キャプション"], EMPHF = "強調・装飾";
const SYS = { "表記": ["句読点", "改行・レイアウト", "表記ゆれ", "文字種・記号", "字面・文字種の並び"], "装飾": [EMPHF], "文": ["文の書き方", "敬体の使い分け", "文長リズム", "文頭・接続・副詞", "誤用・口語・定型", "論述の表現", "論述の順序", "人称・言い切り"], "語彙": ["品詞の構成", "品詞の並び", "機能語の並び", "語彙の豊富さ", "読点と文節", "拍のリズム"], "助詞語尾": ["助詞・語尾"] };
// 全観点の z行列 と 距離行列を、特徴量の値・並びから独立に作る
function buildRef(items, dist, withMorph, withArt, withEmph) {
  const texts = items.map((x) => x.text), R = texts.map((t) => S.rawFeatures(t)), act = [...BASE, ...(withMorph ? MORPH : []), ...(withArt ? ARTF : []), ...(withEmph ? [EMPHF] : [])].filter((f) => !S.excluded || true);
  const Z = {}, D = {};
  for (const f of act) {
    let r;
    if (f === "助詞・語尾") r = gramRef(texts);
    else if (f === "論述の順序") r = seqRef(R.map((x) => x.__roles), [1, 2, 3], 120);
    else if (f === "品詞の並び") r = seqRef(R.map((x) => x.__tok.pos), [1, 2, 3], 250);
    else if (f === "機能語の並び") r = seqRef(R.map((x) => x.__tok.func), [1, 2], 200);
    else if (f === "評価語の結びつき") { // 3.3: 数値版と並び版の平均。impostors用のz行列は、最後に計算した並び版
      const a = numRef(R.map((x) => x[f])), b = seqRef(R.map((x) => x.__col), [1], 150), ma = median(offdiag(a.D)) || 1, mb = median(offdiag(b.D)) || 1;
      r = { Z: b.Z, D: a.D.map((row, i) => row.map((v, j) => ((v / ma + b.D[i][j] / mb) / 2) * ma)) };
    }
    else if (ARTF.includes(f)) r = numRef(dist.afeats.map((x) => x[f]));
    else if (f === EMPHF) r = numRef(dist.efeats.map((x) => x[f]));
    else r = numRef(R.map((x) => x[f]));
    Z[f] = r.Z; D[f] = r.D;
  }
  return { act, Z, D };
}
function compareFamilies(tag, ref, dist) {
  ok(tag + " 使う観点の並び", dist.active.join(","), ref.act.join(",").replace(/^/, "")) ;
  for (const f of dist.active) { let mx = 0; const A = dist.fam[f], B = ref.D[f]; for (let i = 0; i < A.length; i++) for (let j = 0; j < A.length; j++) mx = Math.max(mx, Math.abs(A[i][j] - B[i][j])); ok(tag + " 距離 " + f + " 最大差", mx, 0, 1e-9); }
}
function weightsRef(ref, hp) { // 4 と 5
  const act = ref.act, Wt = {}, rel = {};
  for (const f of act) {
    const sk = Object.keys(SYS).find((k) => SYS[k].includes(f)), n = sk ? act.filter((g) => SYS[sk].includes(g)).length : 1;
    const D = ref.D[f], md = median(offdiag(D)) || 1;
    if (hp.length) { const h = hp.reduce((a, [p, q]) => a + D[p][q], 0) / hp.length; rel[f] = Math.max(0.2, Math.min(1, 1 - h / md)); } else rel[f] = 1;
    Wt[f] = rel[f] / n;
  }
  const ws = act.reduce((a, f) => a + Wt[f], 0), n = ref.D[act[0]].length, O = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const f of act) { const md = median(offdiag(ref.D[f])) || 1; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) O[i][j] += (Wt[f] * ref.D[f][i][j]) / md / ws; }
  return { Wt, rel, O };
}
// mulberry32(文書の 8.2)
const mulberry = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function impRef(Zs, scale, act, a, b, imps, iters, seed) { // 8.2
  if (imps.length < 2) return null; const rng = mulberry(seed); let win = 0, tot = 0;
  for (let t = 0; t < iters; t++) {
    const sel = {};
    for (const f of act) { const nc = Zs[f][0].length, cols = []; for (let c = 0; c < nc; c++) if (rng() < 0.5) cols.push(c); if (!cols.length && nc) cols.push(Math.floor(rng() * nc)); sel[f] = cols; }
    const d = (i, j) => { let s = 0; for (const f of act) { const cs = sel[f]; if (!cs.length) continue; let u = 0; for (const c of cs) u += Math.abs(Zs[f][i][c] - Zs[f][j][c]); s += u / cs.length / scale[f]; } return s / act.length; };
    let sub = imps.filter(() => rng() < 0.5); if (sub.length < 2) sub = imps.slice(0, 2);
    const dab = d(a, b); let ma = Infinity, mb = Infinity; for (const m of sub) { ma = Math.min(ma, d(a, m)); mb = Math.min(mb, d(b, m)); }
    win += (dab < ma ? 1 : 0) + (dab < mb ? 1 : 0); tot += 2;
  }
  return win / tot;
}
// ---------- 合成文章(固定シード) ----------
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), pick = (a) => a[Math.floor(rnd() * a.length)];
const gen = (W, P, E, n, deco) => { let t = ""; for (let i = 0; i < n; i++) { let u = pick(W) + (rnd() < 0.5 ? pick(P) : "") + pick(E); if (deco && rnd() < deco) u = "**" + u + "**"; t += u + (rnd() < 0.3 ? "\n\n" : "") + (deco && rnd() < 0.02 ? "\n\n## " + pick(["まとめ", "経緯", "感想"]) + "\n\n" : ""); } return t; };
const W1 = ["今日は", "天気が", "田中さんは", "公園で", "友達と", "電車に", "仕事の", "話を"], W2 = ["明日の", "会議で", "鈴木容疑者が", "確認し", "部長が", "予算を", "計画の", "結果を"];
const E1 = ["立派だと思う。", "誠実だった。", "と思う。", "のです。"], E2 = ["最低でした。", "ですね…", "かな。", "悪質です！"];

function main(withMorph) {
  console.log("\n===== 形態素の観点: " + (withMorph ? "あり(辞書を使用)" : "なし") + " =====");
  seed = 12345;
  // ---- 簡易モード ----
  const A = [0, 1, 2].map((i) => ({ name: "A" + i, text: gen(W1, ["、"], E1, 450) })), B = [0, 1, 2].map((i) => ({ name: "B" + i, text: gen(W2, ["，", ""], E2, 450) }));
  const cut = (body) => { const s = body.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [body]; let acc = 0, c = 0; for (let i = 0; i < s.length; i++) { acc += s[i].length; if (acc >= body.length / 2) { c = acc; break; } } return c; };
  const units = []; [[A, 0], [B, 1]].forEach(([G, g]) => G.forEach((x, i) => { const t = (g ? "b" : "a") + i, c = cut(x.text); if (norm(x.text).length < 1600) units.push({ g, t, text: x.text }); else units.push({ g, t, text: x.text.slice(0, c) }, { g, t, text: x.text.slice(c) }); }));
  const items = units.map((u) => ({ name: u.t, text: u.text })), n = units.length;
  S.setExclude(S.CONTENT);
  const R = S.simple(A, B);
  S.setExclude([]); const distAll = S.distances(items); S.setExclude(S.CONTENT);
  const dist = S.distances(items);
  // 立場の軸の観点を含めた距離も検証
  compareFamilies("簡易(全観点)", buildRef(items, distAll, withMorph, false, true && distAll.active.includes(EMPHF)), distAll);
  const refS = buildRef(items, dist, withMorph, false, dist.active.includes(EMPHF));
  refS.act = refS.act.filter((f) => !S.CONTENT.includes(f)); // 簡易モードの文体の計算: 立場の軸の観点を除く
  console.log("簡易 単位数", n, "文体の観点数", dist.active.length);
  const hp = []; units.forEach((u, i) => units.forEach((v, j) => { if (i < j && u.t === v.t) hp.push([i, j]); }));
  const Wr = weightsRef(refS, hp), O = Wr.O;
  const part = (D, lab) => { const cr = [], wd = [], wh = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (lab[units[i].t] !== lab[units[j].t]) cr.push(D[i][j]); else if (units[i].t !== units[j].t) { if (lab[units[i].t] === 0) wd.push(D[i][j]); } else wh.push(D[i][j]); } const m = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null); return { cross: m(cr), wd: m(wd), wh: m(wh) }; };
  const lab = {}; units.forEach((u) => (lab[u.t] = u.g));
  const P = part(O, lab), w = P.wd != null ? P.wd : P.wh, Rr = P.cross / w;
  ok("簡易 AB間", R.rows[0].cross, P.cross); ok("簡易 内側", R.rows[0].within, w); ok("簡易 差の指標R", R.rows[0].R, Rr);
  ok("簡易 近さ", Math.min(100, 100 / R.rows[0].R), Math.min(100, 100 / Rr));
  for (const f of refS.act) { const q = part(refS.D[f], lab), wf = q.wd != null ? q.wd : q.wh, row = R.rows.find((x) => x.fam === f); ok("簡易 観点別R " + f, row.R, q.cross / wf); ok("簡易 観点別の重み " + f, row.weight, Wr.Wt[f], 1e-9); }
  ok("簡易 類似度", Math.min(100, 100 * R.absn.h / R.absn.cross), Math.min(100, 100 * P.wh / P.cross));
  // 傾向(6.2): 数値の特徴量を持つ観点の d_j を独立に計算
  const gA = units.map((u, i) => (u.g === 0 ? i : -1)).filter((i) => i >= 0), gB = units.map((u, i) => (u.g === 1 ? i : -1)).filter((i) => i >= 0);
  const mn = (v) => v.reduce((a, b) => a + b, 0) / v.length, vr = (v) => { const m = mn(v); return v.length > 1 ? v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1) : 0; };
  const Rw = units.map((u) => S.rawFeatures(u.text)); let num = 0, den = 0;
  for (const f of refS.act) {
    if (!Rw[0][f] || typeof Rw[0][f] !== "object") continue; const ds = [];
    for (const nm of Object.keys(Rw[0][f])) {
      const val = (i) => (nm.includes("/千字") ? Math.log1p(Rw[i][f][nm]) : Rw[i][f][nm]), a = gA.map(val), b = gB.map(val);
      if (a.some((x) => !isFinite(x)) || b.some((x) => !isFinite(x))) continue;
      const sdAll = Math.sqrt(vr([...a, ...b])); if (sdAll < 1e-9) continue;
      const sw = (vr(a) * (a.length - 1) + vr(b) * (b.length - 1)) / Math.max(a.length + b.length - 2, 1), sd = Math.max(Math.sqrt(sw), 0.25 * sdAll);
      ds.push(Math.abs(Math.max(-4, Math.min(4, (mn(a) - mn(b)) / sd))));
    }
    if (ds.length) { num += Wr.Wt[f] * mn(ds); den += Wr.Wt[f]; }
  }
  const obs = num / den, E0 = 0.798 * Math.sqrt(1 / A.length + 1 / B.length) * 1.15;
  ok("簡易 傾向 obs", R.trend.obs, obs); ok("簡易 傾向 E0", R.trend.E0, E0); ok("簡易 傾向の点数", R.trend.score, Math.min(100, (100 * E0) / Math.max(obs, 1e-9)));
  // 置換検定(6.5): 全割り当てを列挙
  const texts = [...new Set(units.map((u) => u.t))], nt = texts.length, nA = A.length; let ge = 0, m = 0; const nulls = [];
  const rec = (st, cur) => { if (cur.length === nA) { const lb = {}; texts.forEach((t, i) => (lb[t] = cur.includes(i) ? 0 : 1)); const q = part(O, lb), v = q.cross / (q.wd != null ? q.wd : q.wh); m++; if (v >= Rr - 1e-12) ge++; const isTrue = cur.every((i) => i < nA), isMirror = nA === nt - nA && cur.every((i) => i >= nA); if (!isTrue && !isMirror) nulls.push(v); return; } for (let i = st; i < nt; i++) { cur.push(i); rec(i + 1, cur); cur.pop(); } };
  rec(0, []); nulls.sort((a, b) => a - b); const qq = (f) => nulls[Math.min(nulls.length - 1, Math.floor(f * nulls.length))];
  ok("置換検定 通り数", R.combos, m); ok("置換検定 p", R.p, ge / m); ok("置換検定 帯 5%", R.nullQ.q05, qq(0.05)); ok("置換検定 帯 95%", R.nullQ.q95, qq(0.95));
  const gm = (v) => Math.exp(v.reduce((a, x) => a + Math.log(Math.max(x, 1)), 0) / v.length);
  console.log("参考: 総合点(幾何平均)", gm([Math.min(100, 100 / Rr), Math.min(100, (100 * E0) / obs), Math.min(100, 100 * P.wh / P.cross)]).toFixed(1));

  // ---- 詳細モード: 順位とimpostors法 ----
  seed = 777;
  const md = (g, W, P_, E, k, deco) => Array.from({ length: k }, (_, i) => { const t = gen(W, P_, E, 420, deco), a = S.parseArticle(t, { format: "md" }); return { name: g + i, text: a.body, art: a }; });
  const Q = [md("Q0", W1, ["、"], E1, 1, 0.15)[0], md("Q1", W2, ["，", ""], E2, 1, 0.15)[0], md("Q2", W1, ["、"], E1, 1, 0.15)[0]].map((x, i) => ({ ...x, name: "Q" + i })), C = [...md("C", W2, ["，", ""], E2, 3, 0.05), ...md("D", W1, ["、"], E2, 2, 0.1), ...md("E", W1, ["、", ""], E1, 1, 0.2)].map((x, i) => ({ ...x, name: "C" + i })), q = Q.length, all = [...Q, ...C];
  S.setExclude([]); const r = S.compare(Q, C), dd = S.distances(all);
  const ref = buildRef(all, dd, withMorph, true, dd.active.includes(EMPHF));
  console.log("詳細 観点数", ref.act.length);
  compareFamilies("詳細", ref, dd);
  // 順位(8.1)
  const key = "総合", Dm = r.D; let rk = 0;
  for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
    const refv = []; for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (!(a < q && b < q)) refv.push(Dm[a][b]);
    const d = Dm[i][j], below = refv.filter((x) => x < d - 1e-12).length, tie = refv.filter((x) => Math.abs(x - d) <= 1e-12).length;
    ok("順位 " + all[i].name + "-" + all[j].name, r.pairs.find((p) => p.a === all[i].name && p.b === all[j].name).cells[key].rank, (below + 0.5 * tie) / refv.length); rk++;
  }
  // impostors(8.2)
  const scale = {}; for (const f of ref.act) scale[f] = median(offdiag(ref.D[f])) || 1;
  const impIdx = C.map((_, k) => q + k), cp = []; for (let i = 0; i < impIdx.length; i++) for (let j = i + 1; j < impIdx.length; j++) cp.push([impIdx[i], impIdx[j]]);
  const pr = mulberry(777); cp.sort(() => pr() - 0.5);
  const nullS = []; for (const [x, y] of cp.slice(0, 60)) { const sc = impRef(ref.Z, scale, ref.act, x, y, impIdx.filter((k) => k !== x && k !== y), 200, 1000 + x * 100 + y); if (sc !== null) nullS.push(sc); }
  nullS.sort((a, b) => a - b);
  for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
    const sc = impRef(ref.Z, scale, ref.act, i, j, impIdx, 400, 5000 + i * 100 + j), row = r.imp.find((x) => x.a === all[i].name && x.b === all[j].name);
    ok("impostors " + all[i].name + "-" + all[j].name, row.score, sc);
    ok("  対照ペアの中央値", row.nullMed, nullS[Math.floor(nullS.length / 2)]); ok("  対照ペアの最大", row.nullMax, nullS[nullS.length - 1]); ok("  対照ペアのうち同等以上", row.nullGe, nullS.filter((x) => x >= sc - 1e-12).length / nullS.length);
  }
  console.log("対照どうしの組の数", nullS.length);

  // ---- 基準の群と比べる(8.5) ----
  seed = 4242;
  const mkA = (nm, W, P_, E, k) => Array.from({ length: k }, (_, i) => ({ name: nm + i, text: gen(W, P_, E, 420) }));
  const Rf = mkA("R", W1, ["、"], E1, 5), G1 = mkA("S", W1, ["、"], E1, 3), G2 = mkA("T", W2, ["，", ""], E2, 3), G3 = mkA("U", W1, ["、", ""], E2, 2);
  S.setExclude([]);
  const ag = S.against(Rf, [{ name: "g1", items: G1 }, { name: "g2", items: G2 }, { name: "g3", items: G3 }]);
  const whole = [...Rf, ...G1, ...G2, ...G3], itemsA = whole.map((x) => ({ name: x.name, text: x.text })), hpA = [];
  whole.forEach((x) => { if (norm(x.text).length < 1600) return; const c = cut(x.text); hpA.push([itemsA.length, itemsA.length + 1]); itemsA.push({ name: x.name + "前", text: x.text.slice(0, c) }, { name: x.name + "後", text: x.text.slice(c) }); });
  const distA = S.distances(itemsA), refA = buildRef(itemsA, distA, withMorph, false, distA.active.includes(EMPHF)), WrA = weightsRef(refA, hpA), OA = WrA.O;
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, nR = Rf.length;
  const loo = (D) => Rf.map((_, i) => mean(Rf.map((_, k) => k).filter((k) => k !== i).map((k) => D[i][k])));
  const L = loo(OA);
  ok("基準 内側距離の平均", ag.refMean, mean(L)); L.forEach((x, i) => ok("基準 L_" + i, ag.refLoo[i], x));
  const up = (m) => (L.filter((x) => x > m + 1e-12).length + 0.5 * L.filter((x) => Math.abs(x - m) <= 1e-12).length) / nR;
  let off = nR;
  [G1, G2, G3].forEach((G, gi) => {
    const sc = [];
    G.forEach((x, j) => { const t = off + j, m = mean(Rf.map((_, r) => OA[t][r])), s1 = Math.min(100, 200 * up(m)); sc.push(s1); ok("群" + (gi + 1) + " 記事" + j + " 距離", ag.groups[gi].arts[j].dist, m); ok("群" + (gi + 1) + " 記事" + j + " 点数", ag.groups[gi].arts[j].score, s1); ok("群" + (gi + 1) + " 記事" + j + " 倍率", ag.groups[gi].arts[j].ratio, m / mean(L)); });
    ok("群" + (gi + 1) + " 群の点数", ag.groups[gi].score, mean(sc)); off += G.length;
  });
  const g1f = ag.groups[0].fams[0], idx1 = G1.map((_, j) => nR + j);
  ok("観点別の倍率 " + g1f.fam, g1f.ratio, mean(idx1.flatMap((t) => Rf.map((_, r) => refA.D[g1f.fam][t][r]))) / mean(loo(refA.D[g1f.fam])));
}
function finish() { console.log(fails ? "\n不一致: " + fails + " / " + total + " 件" : "\nすべて一致(" + total + " 件)"); process.exit(fails ? 1 : 0); }
let loadTokenizer = null; try { ({ loadTokenizer } = require("./sudachi.js")); } catch (e) { /* なし */ }
if (!loadTokenizer) { main(false); finish(); }
else loadTokenizer().then((tk) => { main(false); S.setTokenizer(tk); main(true); finish(); })
  .catch((err) => { console.log("辞書を読めませんでした: " + err.message); main(false); finish(); });
