// 保存した結果(本文なし)から復元した記事が、本文から計算した場合と同じ結果を返すかを確かめる。
// 実行: node tests/frozen.js [本文JSONのパス]  (本文JSON: {"ref":[文...],"g1":[...],"g2":[...],"short":[...]})
const fs = require("fs"), path = require("path");
global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../public/core.js"), "utf8"));
const S = global.Stylo, { loadTokenizer } = require("./sudachi.js");
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const W1 = ["今日は", "最近は", "どうやら", "正直なところ", "ところで", "結局"], W2 = ["天気が良かったので", "電車が遅れていて", "新しい本を読んで", "友人と話していて", "仕事が忙しくて", "散歩に出かけて"],
  W3 = ["少し驚きました。", "なるほどと思いました。", "気になっています。", "よく分かりません。", "楽しかったです。", "疲れてしまった。", "面白いと感じた。"];
const mkText = (n, fmt) => { const ps = []; let len = 0; while (len < n) { let p = ""; for (let i = 0; i < 2 + Math.floor(rnd() * 4); i++) { const s = W1[Math.floor(rnd() * 6)] + "、" + W2[Math.floor(rnd() * 6)] + W3[Math.floor(rnd() * 7)]; p += fmt === "html" && rnd() < 0.15 ? "<b>" + s + "</b>" : s; } ps.push(p); len += p.replace(/<[^>]+>/g, "").length; } return fmt === "html" ? ps.map((p) => "<p>" + p + "</p>").join("") : ps.join("\n\n"); };
let S0 = null; if (process.argv[2]) S0 = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const set = (k, n, len, fmt) => S0 && S0[k] ? S0[k].map((t) => ({ t, fmt: "plain" })) : Array.from({ length: n }, () => ({ t: mkText(len, fmt), fmt }));
let fails = 0, total = 0;
const same = (name, a, b) => { total++; const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) { fails++; console.log("不一致:", name); } };
loadTokenizer().catch(() => { console.log("辞書を読めませんでした"); process.exit(1); }).then((tk) => {
  S.setTokenizer(tk);
  const mk = (src, pre) => src.map((x, i) => { const art = S.parseArticle(x.t, { format: x.fmt }); return { name: pre + i, text: art.body, art }; });
  const fz = (arr) => arr.map((x) => { const rec = JSON.parse(JSON.stringify(S.freeze(x.art, x.name))); return S.thaw(rec, x.name); });
  for (const fmt of ["html", "plain"]) {
    const R = set("ref", 5, 3000, fmt), G1 = set("g1", 3, 3000, fmt), G2 = set("g2", 3, 3000, fmt), SH = set("short", 1, 1200, fmt);
    const ref = mk(R, "r"), g1 = mk(G1, "a"), g2 = mk(G2, "b"), sh = mk(SH, "s"), ref2 = fz(ref), g1b = fz(g1), g2b = fz(g2), shb = fz(sh);
    const strip = (r) => JSON.parse(JSON.stringify(r, (k, v) => (k === "names" ? undefined : v)));
    for (const ex of [[], S.CONTENT]) {
      S.setExclude(ex);
      same(fmt + " against(群ごと)/" + ex.length, S.against(ref, [{ name: "A", items: g1 }]).groups, S.against(ref2, [{ name: "A", items: g1b }]).groups);
      same(fmt + " against(短い記事)/" + ex.length, S.against(ref, [{ name: "S", items: sh }]).groups, S.against(ref2, [{ name: "S", items: shb }]).groups);
      same(fmt + " against(D)/" + ex.length, S.against(ref, [{ name: "A", items: g1 }, { name: "B", items: g2 }]).D, S.against(ref2, [{ name: "A", items: g1b }, { name: "B", items: g2b }]).D);
      const q1 = S.simple(ref, g1), q2 = S.simple(ref2, g1b); same(fmt + " simple/" + ex.length, { rows: q1.rows, trend: q1.trend && q1.trend.score, absn: q1.absn }, { rows: q2.rows, trend: q2.trend && q2.trend.score, absn: q2.absn });
      same(fmt + " many/" + ex.length, S.many([...ref, ...g1]).D, S.many([...ref2, ...g1b]).D);
    }
    S.setExclude([]);
    same(fmt + " topicSim", S.topicSim(ref, g1), S.topicSim(ref2, g1b));
    const d1 = S.distances([...ref, ...g1]), d2 = S.distances([...ref2, ...g1b]);
    same(fmt + " distances(全観点)", d1.overall, d2.overall); same(fmt + " distances(記事の観点)", d1.afeats, d2.afeats); same(fmt + " distances(強調)", d1.efeats, d2.efeats);
    const wd = (x) => JSON.stringify(S.words(x.text).sort((p, q) => (p.k + p.w < q.k + q.w ? -1 : 1))); same(fmt + " ワードクラウド", ref.map(wd), ref2.map(wd));
    const co = (x) => JSON.stringify(S.cooc(x.text).slice().sort((p, q) => ((p[0] + p[1]) < (q[0] + q[1]) ? -1 : 1))); same(fmt + " 共起", ref.map(co), ref2.map(co));
    same(fmt + " 長さ", ref.map((x) => S.norm(x.text).length), ref2.map((x) => x.len));
  }
  console.log(fails ? "\n不一致: " + fails + " / " + total + " 件" : "\nすべて一致(" + total + " 件)"); process.exit(fails ? 1 : 0);
});
