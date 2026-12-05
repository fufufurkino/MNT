// 文体比較コア(ブラウザ/Node両対応)。6つの観点ごとに距離を出し、対照群との相対順位で評価する。
(function (root) {
  const cntRe = (s, re) => { const m = s.match(re); return m ? m.length : 0; };
  const cntStr = (s, t) => s.split(t).length - 1;
  const share = (a, b, d = 0.5) => (a + b ? a / (a + b) : d);
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const norm = (t) => t.replace(/\s+/g, "");

  const BASE = ["助詞・語尾", "句読点", "改行・レイアウト", "表記ゆれ", "文字種・記号", "文の書き方", "敬体の使い分け", "文長リズム", "文頭・接続・副詞", "誤用・口語・定型", "字面・文字種の並び", "論述の表現", "論述の順序", "人称・言い切り", "立場・評価の語"];
  const MORPH = ["品詞の構成", "品詞の並び", "機能語の並び", "語彙の豊富さ", "読点と文節", "拍のリズム", "呼称・敬称", "評価語の結びつき"];
  const ARTF = ["記事の構造", "タイトル・キャプション"];
  const EMPHF = "強調・装飾", EMKINDS = ["太字", "斜体", "下線", "取消線", "文字色", "文字サイズ", "背景色"];
  const FAMILIES = [...BASE, ...MORPH, ...ARTF, EMPHF];
  let TK = null;  // 形態素解析の関数(テキスト → Sudachi の形態素の配列)。読み込めた場合のみ
  const cache = new Map();
  const FZF = new Map(), FZG = new Map();  // 保存済みの結果から復元した特徴量(本文を持たない記事用)
  const VERSION = "2.0.0", FEATURE_FORMAT = 2;
  // 形態素解析の解析器と辞書。変えると点数が変わるため、変えたときは版の1桁目を上げる(docs/release.md)
  const TOKENIZER = "Sudachi+SudachiDict-small-20260723";

  // ---- 観点1: ひらがな+句読点のn-gram(話題語を含まない) ----
  const OK = /^[ぁ-ゟ、。！？ー]+$/;
  function grams(text) {
    if (FZG.has(text)) return FZG.get(text);
    const s = norm(text), c = new Map();
    for (let n = 1; n <= 3; n++)
      for (let i = 0; i + n <= s.length; i++) {
        const g = s.slice(i, i + n);
        if (OK.test(g)) c.set(g, (c.get(g) || 0) + 1);
      }
    let tot = 0; for (const [g, v] of c) if (g.length === 1) tot += v;
    return { c, tot: tot || 1 };
  }
  let LASTZ = null;  // 直近のz得点行列(impostors法で再利用)
  function zDist(F) {
    const m = F.length, nf = F[0] ? F[0].length : 0;
    const mean = [], sd = [];
    for (let j = 0; j < nf; j++) {
      let mu = 0; for (const r of F) mu += r[j]; mu /= m;
      let v = 0; for (const r of F) v += (r[j] - mu) ** 2;
      mean.push(mu); sd.push(Math.sqrt(v / m));
    }
    const use = []; for (let j = 0; j < nf; j++) if (sd[j] > 1e-9) use.push(j);
    const Z = F.map((r) => use.map((j) => (r[j] - mean[j]) / sd[j]));
    LASTZ = Z;
    return Z.map((a) => Z.map((b) => (use.length ? a.reduce((t, v, k) => t + Math.abs(v - b[k]), 0) / use.length : 0)));
  }
  function ngramDist(items, K = 300) {
    const P = items.map((x) => grams(x.text));
    const all = new Map();
    P.forEach((p) => { for (const [g, v] of p.c) all.set(g, (all.get(g) || 0) + v); });
    const feats = [...all.entries()].sort((a, b) => b[1] - a[1]).slice(0, K).map((e) => e[0]);
    return zDist(P.map((p) => feats.map((g) => (p.c.get(g) || 0) / p.tot)));
  }

  // ---- 観点2〜6: 数値特徴量 ----
  const ORTHO = [["下さい", "ください"], ["及び", "および"], ["但し", "ただし"], ["全て", "すべて"], ["様々", "さまざま"],
    ["何故", "なぜ"], ["或いは", "あるいは"], ["更に", "さらに"], ["殆ど", "ほとんど"], ["出来", "でき"], ["致し", "いたし"],
    ["頂", "いただ"], ["宜しく", "よろしく"], ["有難う", "ありがとう"], ["色々", "いろいろ"], ["沢山", "たくさん"], ["行なう", "行う"]];
  const PRON = ["私", "わたし", "僕", "ぼく", "俺", "おれ", "自分", "筆者", "当方"];
  const KEITAI = /(です|ます|でした|ました|ません|でしょう|ましょう|ください|ですよ|ますよ|ですね|ますね)$/;
  const JOTAI = /(である|であった|であろう|だった|だろう|のだ|なのだ|だ|ない|まい)$/;
  const CONJ = /^(しかし|だが|けれども|けれど|でも|そして|また|さらに|だから|したがって|つまり|すなわち|なぜなら|ただし|なお|一方|ところが|それで|それでも|そこで|ちなみに|もっとも|さて|では)/;

  function baseFeatures(text) {
    const raw = text.replace(/\r\n?/g, "\n");
    const body = raw.replace(/\s+/g, "");
    const L = Math.max(body.length, 1);
    const k = (n) => (n / L) * 1000;
    const lines = raw.split("\n").filter((l) => l.trim() !== "");
    const nl = Math.max(lines.length, 1);
    const np = Math.max(raw.split(/\n\s*\n/).filter((p) => p.trim() !== "").length, 1);
    const nTerm = cntRe(body, /[。！？!?]/g);
    const sents = raw.split(/[。！？!?\n]+/).map((s) => s.replace(/\s+/g, "").replace(/[」』）)】”"’']+$/, "")).filter(Boolean);
    const ns = Math.max(sents.length, 1);
    const touten = cntStr(body, "、");
    const lens = sents.map((s) => s.length);
    const mean = lens.reduce((a, b) => a + b, 0) / ns;
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / ns);
    const kei = sents.filter((s) => KEITAI.test(s)).length, jo = sents.filter((s) => JOTAI.test(s)).length;
    const pc = PRON.map((p) => cntStr(body, p)), ptot = pc.reduce((a, b) => a + b, 0);
    const F = {};

    F["句読点"] = {
      "読点/文": touten / ns,
      "読点/千字": k(touten),
      "読点直前が助詞の率": cntRe(body, /[はがをにでともてへ]、/g) / Math.max(touten, 1),
      "句点。/千字": k(cntStr(body, "。")),
      "全角コンマ，/千字": k(cntStr(body, "，")),
      "半角コンマ,/千字": k(cntStr(body, ",")),
      "全角！/千字": k(cntStr(body, "！")), "半角!/千字": k(cntStr(body, "!")),
      "全角？/千字": k(cntStr(body, "？")), "半角?/千字": k(cntStr(body, "?")),
      "！？連続/千字": k(cntRe(body, /[！？!?]{2,}/g)),
      "三点リーダ…/千字": k(cntStr(body, "…")), "中黒・・・/千字": k(cntStr(body, "・・・")), "半角...連続/千字": k(cntRe(body, /\.{3,}/g)),
      "ダッシュ/千字": k(cntRe(body, /[―—─－]/g)), "波線〜/千字": k(cntRe(body, /[〜~～]/g)),
      "「」/千字": k(cntStr(body, "「")), "『』/千字": k(cntStr(body, "『")),
      "全角（）/千字": k(cntStr(body, "（")), "半角()/千字": k(cntStr(body, "(")), "【】/千字": k(cntStr(body, "【")),
      "句点が括弧内に入る率": cntStr(body, "。」") / Math.max(cntStr(body, "」"), 1),
    };

    F["改行・レイアウト"] = {
      "段落数/千字": k(np),
      "段落平均字数": L / np,
      "行平均字数": L / nl,
      "改行数/千字": k(cntStr(raw, "\n")),
      "空行率": cntRe(raw, /\n[ \t　]*\n/g) / nl,
      "連続空行率": cntRe(raw, /\n[ \t　]*\n[ \t　]*\n/g) / nl,
      "句点直後に改行する率": cntRe(raw, /[。！？!?][」』）)]*[ \t　]*\n/g) / Math.max(nTerm, 1),
      "行末が句点等でない率": lines.filter((l) => !/[。！？!?…」』）)\]】]$/.test(l.trim())).length / nl,
      "1行1文以下の率": lines.filter((l) => cntRe(l, /[。！？!?]/g) <= 1).length / nl,
      "行頭全角スペース率": lines.filter((l) => l.startsWith("　")).length / nl,
      "行頭半角スペース率": lines.filter((l) => l.startsWith(" ")).length / nl,
      "行末スペース率": lines.filter((l) => /[ 　]+$/.test(l)).length / nl,
      "行頭記号率": lines.filter((l) => /^[\s　]*[・\-*■□●○◆◇▼▲※#＃>＞◎☆★①-⑩]/.test(l)).length / nl,
      "行頭括弧率": lines.filter((l) => /^[\s　]*[「『（(【]/.test(l)).length / nl,
    };

    F["表記ゆれ"] = {};
    for (const [a, b] of ORTHO) F["表記ゆれ"][`${a}/${b}の漢字率`] = share(cntStr(body, a), cntStr(body, b));
    const hw = cntRe(body, /[A-Za-z0-9]/g), fw = cntRe(body, /[Ａ-Ｚａ-ｚ０-９]/g);
    F["表記ゆれ"]["全角英数の率"] = share(fw, hw);
    F["表記ゆれ"]["漢数字の率"] = share(cntRe(body, /[一二三四五六七八九十百千万]/g), cntRe(body, /[0-9０-９]/g));
    F["表記ゆれ"]["てる/ている(てる率)"] = share(cntRe(body, /てる/g), cntStr(body, "ている"));

    F["文字種・記号"] = {
      "ひらがな率": cntRe(body, /[ぁ-ゟ]/g) / L,
      "カタカナ率": cntRe(body, /[゠-ヿ]/g) / L,
      "漢字率": cntRe(body, /[一-鿿々]/g) / L,
      "半角英数率": hw / L, "全角英数率": fw / L,
      "長音ー/千字": k(cntStr(body, "ー")),
      "絵文字/千字": k(cntRe(body, /\p{Extended_Pictographic}/gu)),
      "カスタム絵文字/千字": k(cntRe(body, /[\ue000-\uf8ff]/g)),
      "w・草/千字": k(cntRe(body, /[wｗ]{2,}|草/g)),
      "(笑)等/千字": k(cntRe(body, /[（(][笑泣汗涙]+[）)]/g)),
      "URL/千字": k(cntRe(raw, /https?:\/\//g)),
      "全角スペース/千字": k(cntStr(raw, "　")), "半角スペース/千字": k(cntStr(raw, " ")),
    };

    F["文の書き方"] = {
      "文長平均": mean, "文長中央値": median(lens), "文長標準偏差": sd,
      "長文(60字超)率": lens.filter((n) => n > 60).length / ns,
      "短文(15字以下)率": lens.filter((n) => n <= 15).length / ns,
      "敬体率": kei / ns, "常体率": jo / ns,
      "体言止め率": sents.filter((s) => /[一-鿿゠-ヿー]$/.test(s)).length / ns,
      "疑問率": cntRe(body, /[？?]/g) / ns,
      "敬体常体の混在度": Math.min(kei, jo) / Math.max(kei + jo, 1),
      "文頭接続詞率": sents.filter((s) => CONJ.test(s)).length / ns,
      "一人称/千字": k(ptot),
      "と思/千字": k(cntStr(body, "と思")),
      "ですよ・ですね等/千字": k(cntRe(body, /(ですよ|ますよ|ですね|ますね|でしょ)/g)),
      "のです・んだ/千字": k(cntRe(body, /(のです|んです|のだ|んだ)/g)),
      "反語(ではないか)/千字": k(cntRe(body, /(ではないか|じゃないか|ではないでしょうか|ではありませんか)/g)),
    };
    PRON.forEach((p, i) => { F["文の書き方"][`一人称「${p}」の割合`] = ptot ? pc[i] / ptot : 0; });

    // ---- 追加観点 ----
    const cls = sents.map((s) => (KEITAI.test(s) ? "k" : JOTAI.test(s) ? "j" : "o"));
    const kj = cls.filter((c) => c !== "o");
    let sw = 0; for (let i = 1; i < kj.length; i++) if (kj[i] !== kj[i - 1]) sw++;
    const seg = (a, b) => { const x = cls.slice(a, b); return share(x.filter((c) => c === "k").length, x.filter((c) => c === "j").length); };
    const hd = Math.max(1, Math.ceil(ns * 0.2));
    let qK = 0, qJ = 0;
    for (const m of body.matchAll(/「([^」]*)」/g)) for (const piece of m[1].split(/[。！？!?]+/)) { if (KEITAI.test(piece)) qK++; else if (JOTAI.test(piece)) qJ++; }
    const endRate = (re) => sents.filter((x) => re.test(x)).length / ns;
    F["敬体の使い分け"] = {
      "文末です率": endRate(/です$/), "文末でした率": endRate(/でした$/),
      "文末ます率": endRate(/(?<!ござい|いたし|致し)ます$/), "文末ました率": endRate(/ました$/), "文末ません率": endRate(/ません$/),
      "文末でしょう率": endRate(/でしょう$/), "文末ましょう率": endRate(/ましょう$/), "文末ください率": endRate(/ください$/),
      "文末ございます率": endRate(/ございます$/), "文末いたします率": endRate(/(いたします|致します)$/),
      "ですが・ますが/千字": k(cntRe(body, /(です|ます)が/g)), "ですので・ますので/千字": k(cntRe(body, /(です|ます)ので/g)), "ですから/千字": k(cntStr(body, "ですから")),
      "冒頭の敬体率": seg(0, hd), "中盤の敬体率": seg(hd, Math.max(ns - hd, hd + 1)), "結びの敬体率": seg(Math.max(ns - hd, 0), ns),
      "引用内の敬体率": share(qK, qJ), "地の文の敬体率": share(kei, jo),
      "敬体常体の切替率": kj.length > 1 ? sw / (kj.length - 1) : 0,
    };

    const mu = mean || 1;
    const diffs = []; for (let i = 1; i < lens.length; i++) diffs.push(Math.abs(lens[i] - lens[i - 1]));
    let num = 0, den = 0;
    for (let i = 0; i < lens.length; i++) den += (lens[i] - mean) ** 2;
    for (let i = 1; i < lens.length; i++) num += (lens[i] - mean) * (lens[i - 1] - mean);
    const sortedL = [...lens].sort((a, b) => a - b);
    const qt = (p) => (sortedL.length ? sortedL[Math.min(sortedL.length - 1, Math.floor(p * sortedL.length))] : 0);
    const paraFirst = raw.split(/\n\s*\n/).map((p) => (p.split(/[。！？!?\n]+/).map((x) => x.replace(/\s+/g, "")).find(Boolean) || "").length).filter((n) => n > 0);
    const cc = sents.map((x) => cntStr(x, "、")), ccm = cc.reduce((a, b) => a + b, 0) / ns;
    F["文長リズム"] = {
      "文長の変動係数": sd / mu,
      "隣接文の長さ差(平均)/平均文長": (diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0) / mu,
      "隣接文長の自己相関": lens.length >= 4 && den ? num / den : 0,
      "文長10%点": qt(0.1), "文長90%点": qt(0.9),
      "最短文率(8字以下)": lens.filter((n) => n <= 8).length / ns, "超長文率(100字超)": lens.filter((n) => n > 100).length / ns,
      "段落冒頭文の長さ/平均文長": (paraFirst.length ? paraFirst.reduce((a, b) => a + b, 0) / paraFirst.length : mu) / mu,
      "最初の文の長さ/平均文長": (lens[0] || mu) / mu, "最後の文の長さ/平均文長": (lens[lens.length - 1] || mu) / mu,
      "文あたり読点の標準偏差": Math.sqrt(cc.reduce((a, b) => a + (b - ccm) ** 2, 0) / ns),
      "読点なし文率": cc.filter((n) => n === 0).length / ns, "読点3つ以上の文率": cc.filter((n) => n >= 3).length / ns,
      "括弧補足を含む文の率": sents.filter((x) => /[（(]/.test(x)).length / ns,
    };

    const ini = (re) => sents.filter((x) => re.test(x)).length / ns;
    F["文頭・接続・副詞"] = {
      "文頭逆接率": ini(/^(しかし|だが|けれども|けれど|ところが|でも|とはいえ|もっとも)/),
      "文頭順接率": ini(/^(だから|したがって|そのため|それで|ゆえに|そこで|すると|なので)/),
      "文頭添加率": ini(/^(そして|また|さらに|しかも|加えて|なお|それに)/),
      "文頭説明率": ini(/^(つまり|すなわち|たとえば|例えば|なぜなら|要するに|ただし|ちなみに)/),
      "文頭転換率": ini(/^(さて|ところで|では|一方|他方)/),
      "文頭指示語率": ini(/^(これ|それ|あれ|この|その|あの|ここ|そこ)/),
      "文頭一人称率": ini(/^(私|わたし|僕|ぼく|俺|おれ|自分)/),
      "文頭括弧率": ini(/^[「『（(]/), "文頭数字率": ini(/^[0-9０-９]/),
      "ので/千字": k(cntStr(body, "ので")), "から/千字": k(cntStr(body, "から")),
      "けれど・けど/千字": k(cntRe(body, /(けれど|けど)/g)), "が、/千字": k(cntStr(body, "が、")),
      "ため/千字": k(cntStr(body, "ため")), "ものの/千字": k(cntStr(body, "ものの")), "ながら/千字": k(cntStr(body, "ながら")),
      "にもかかわらず/千字": k(cntStr(body, "にもかかわらず")), "わけ/千字": k(cntStr(body, "わけ")),
      "こと/千字": k(cntStr(body, "こと")), "もの/千字": k(cntStr(body, "もの")),
      "ような・ように/千字": k(cntRe(body, /(ような|ように)/g)), "という/千字": k(cntStr(body, "という")),
      "という(かな)の率": share(cntStr(body, "という"), cntStr(body, "と言う")),
      "やはり(やはり率)": share(cntStr(body, "やはり"), cntStr(body, "やっぱり")),
    };
    for (const w of ["とても", "非常に", "かなり", "すごく", "大変", "極めて", "本当に", "もちろん", "確かに", "むしろ", "そもそも", "あくまで", "まず", "まあ", "やっぱり", "決して", "全く", "実際"])
      F["文頭・接続・副詞"][`${w}/千字`] = k(cntStr(body, w));

    const tail = body.slice(-40);
    F["誤用・口語・定型"] = {
      "させていただ/千字": k(cntStr(body, "させていただ")), "させて頂/千字": k(cntStr(body, "させて頂")),
      "二重敬語/千字": k(cntRe(body, /(おっしゃられ|仰られ|なされ|いらっしゃられ|ご覧になられ|お見えになられ)/g)),
      "ら抜き/千字": k(cntRe(body, /(見れ|食べれ|出れ|来れ|寝れ|着れ|考えれ|感じれ)[るなばま]/g)),
      "さ入れ/千字": k(cntRe(body, /(読ま|行か|書か|飲ま|話さ|帰ら|やら|待た)させて/g)),
      "っていう・とゆう/千字": k(cntRe(body, /(っていう|ていう|とゆう|ってゆう)/g)),
      "のほう/千字": k(cntRe(body, /(の方|のほう)/g)),
      "助詞重複(打ち間違い)/千字": k(cntRe(body, /(をを|にに|がが|のの(?!し))/g)),
      "句読点の重複/千字": k(cntRe(body, /。{2,}|、{2,}/g)),
      "半角カナ/千字": k(cntRe(body, /[｡-ﾟ]/g)),
      "括弧対応ずれ/千字": k(Math.abs(cntStr(body, "「") - cntStr(body, "」")) + Math.abs(cntStr(body, "（") - cntStr(body, "）"))),
      "冒頭が挨拶": /^(こんにちは|こんばんは|おはよう|はじめまして|初めまして|お疲れ|ご無沙汰)/.test(body) ? 1 : 0,
      "結びが「以上」系": /以上/.test(tail) ? 1 : 0,
      "結びが依頼・感謝": /(お願い|ありがとう|感謝|ご理解|ご容赦)/.test(tail) ? 1 : 0,
      "結びが「と思う・考える」系": /(と思い|と思う|と考え|と感じ)/.test(tail) ? 1 : 0,
      "結びが疑問・反語": /(でしょうか|ではないか|のか)[。？?！]*$/.test(tail) ? 1 : 0,
    };

    // ---- 字面(文字種の並びと読点位置) ----
    const cl = [];
    for (const ch of body) {
      cl.push(/[ぁ-ゟ]/.test(ch) ? "H" : /[一-鿿々]/.test(ch) ? "K"
        : ch === "ー" ? (cl.length ? cl[cl.length - 1] : "T") : /[゠-ヿ]/.test(ch) ? "T"
        : /[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]/.test(ch) ? "A" : /[、，,]/.test(ch) ? "C" : /[。．！？!?]/.test(ch) ? "E" : "O");
    }
    const N = Math.max(cl.length, 1), CT = cl.filter((c) => c === "C").length, ET = cl.filter((c) => c === "E").length;
    const runs = { H: [], K: [], T: [] }; let cswitch = 0;
    for (let i = 0; i < cl.length;) {
      let j = i; while (j < cl.length && cl[j] === cl[i]) j++;
      if (runs[cl[i]]) runs[cl[i]].push(j - i);
      if (i > 0 && "HKTA".includes(cl[i]) && "HKTA".includes(cl[i - 1])) cswitch++;
      i = j;
    }
    const av = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0), mxv = (a) => (a.length ? Math.max(...a) : 0);
    const sdv = (a) => { const m = av(a); return a.length ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) : 0; };
    const nH = cl.filter((c) => c === "H").length, nK = cl.filter((c) => c === "K").length, nT = cl.filter((c) => c === "T").length;
    const sentK = sents.map((x) => (x.match(/[一-鿿々]/g) || []).length / Math.max(x.length, 1));
    const win = []; for (let i = 0; i + 100 <= cl.length; i += 50) win.push(cl.slice(i, i + 100).filter((c) => c === "K").length / 100);
    const pc2 = { H: 0, K: 0, T: 0 }, nc = { H: 0, K: 0, T: 0 }, ec = { H: 0, K: 0, T: 0 }, hrun = [];
    let bnd = 0;
    for (let i = 0; i < cl.length; i++) {
      if (cl[i] === "C") {
        const p = cl[i - 1] || "O", q2 = cl[i + 1] || "O";
        if (pc2[p] !== undefined) pc2[p]++; if (nc[q2] !== undefined) nc[q2]++;
        if ("HKTA".includes(p) && "HKTA".includes(q2) && p !== q2) bnd++;
        if (p === "H") { let j = i - 1, n = 0; while (j >= 0 && cl[j] === "H") { n++; j--; } hrun.push(n); }
      } else if (cl[i] === "E") { const p = cl[i - 1] || "O"; if (ec[p] !== undefined) ec[p]++; }
    }
    const segL = body.split(/[、，。．！？!?,]/).filter(Boolean).map((x) => x.length), segM = av(segL);
    const iniC = (c) => sents.filter((x) => x && (c === "H" ? /^[ぁ-ゟ]/ : c === "K" ? /^[一-鿿々]/ : /^[゠-ヿ]/).test(x)).length / ns;
    F["字面・文字種の並び"] = {
      "漢字/(漢字+ひらがな)": share(nK, nH), "カタカナ/(カタカナ+ひらがな)": share(nT, nH),
      "ひらがな連続長の平均": av(runs.H), "ひらがな連続長の最大": mxv(runs.H), "ひらがな10連以上の割合": runs.H.length ? runs.H.filter((n) => n >= 10).length / runs.H.length : 0,
      "漢字連続長の平均": av(runs.K), "漢字連続長の最大": mxv(runs.K), "漢字3連以上の割合": runs.K.length ? runs.K.filter((n) => n >= 3).length / runs.K.length : 0,
      "カタカナ連続長の平均": av(runs.T),
      "文字種切替/100字": (cswitch / N) * 100,
      "文ごとの漢字率のばらつき": sdv(sentK), "100字窓の漢字率のばらつき": sdv(win),
      "読点直前:ひらがな率": CT ? pc2.H / CT : 0, "読点直前:漢字率": CT ? pc2.K / CT : 0, "読点直前:カタカナ率": CT ? pc2.T / CT : 0,
      "読点直後:ひらがな率": CT ? nc.H / CT : 0, "読点直後:漢字率": CT ? nc.K / CT : 0, "読点直後:カタカナ率": CT ? nc.T / CT : 0,
      "読点が文字種の境目にある率": CT ? bnd / CT : 0,
      "読点直前のひらがな連続長": av(hrun),
      "読点区間の字数(平均)": segM, "読点区間の字数の変動係数": segM ? sdv(segL) / segM : 0,
      "読点区間が5〜9字の率": segL.length ? segL.filter((n) => n >= 5 && n <= 9).length / segL.length : 0,
      "句点直前:ひらがな率": ET ? ec.H / ET : 0, "句点直前:漢字率": ET ? ec.K / ET : 0, "句点直前:カタカナ率": ET ? ec.T / ET : 0,
      "文頭:ひらがな率": iniC("H"), "文頭:漢字率": iniC("K"), "文頭:カタカナ率": iniC("T"),
    };

    // ---- 論述の表現(規則ベースの近似) ----
    const S2 = (raw.match(/[^。！？!?\n]+[。！？!?]*/g) || []).map((x) => x.trim()).filter(Boolean);
    const n2 = Math.max(S2.length, 1);
    const R = {
      claim: /(べきだ|べきです|べきである|のだ[。！]?$|のです[。！]?$|にほかならない|に違いない|間違いない|断言|主張|と考える|と考えます|と思う|と思います|ではないか|ではないでしょうか|だろう[。]?$|はずだ|はずです)/,
      reasonFront: /[^、。]{2,}(ので|ため|ゆえ|のだから|ことから|ものですから)、/,
      reasonBack: /(からだ|からです|からである|ためだ|ためです|ためである|せいだ|せいです|によるものだ|によるものです|ゆえんだ)[。！]?$/,
      reasonHead: /^(なぜなら|というのも|その理由は|理由は|原因は|なぜかというと|そのわけは)/,
      concl: /^(したがって|ゆえに|よって|だから|このため|そのため|つまり|すなわち|要するに|結局|結論として|以上のように|こうして)/,
      concHead: /^(確かに|たしかに|もちろん|なるほど|いかにも)/,
      concBody: /(かもしれない|ではあるが|ではあるものの|としても|であっても|とはいえ|ものの)[、。]/,
      preempt: /(と(言われ|いわれ)るかもしれ|という(批判|反論|意見|声|指摘)|と(思われ|考えられ)るかもしれ|という人もいる|と言う人もいる|との(指摘|批判))/,
      adv: /^(しかし|だが|けれども|けれど|でも|ただ|ところが)/,
      ex: /^(例えば|たとえば|具体的には|実際に?|現に)/,
      quote: /「[^」]{4,}」/,
      hear: /(によると|によれば|と述べ|と語っ|と発言|と書い|とされ|と言われ|という話|らしい|とのこと)/,
      denial: /(ではありません|ではない|していません|していない|事実無根|誤解|身に覚え|覚えはな|そのような事実)/,
      justify: /(つもり|意図|目的|しかたな|仕方が|やむを得|必要があっ|必要でし|必要だっ|正当|のために)/,
      sorry: /(申し訳|お詫び|謝罪|反省|すみません|ごめん|不徳|至らな|不手際)/,
      blame: /(誹謗|中傷|デマ|嘘|うそ|虚偽|事実無根|言いがかり|濡れ衣|でっち上げ|捏造|憶測|悪意|攻撃|嫌がらせ|一方的)/,
      harm: /(被害|迷惑|傷つ|辛い|つらい|苦しい|苦痛|損害|不利益|困っ|眠れ)/,
      num: /[0-9０-９]+[ 　]?(年|月|日|円|人|件|%|％|回|時|分|名)/,
      firstPast: /(私|僕|わたし|自分|当方)[はがも].{0,30}(した|しました|だった|でした|思った|感じた|思いました|感じました)/,
    };
    const rt = (re) => S2.filter((x) => re.test(x)).length / n2;
    const per = (re) => k(S2.filter((x) => re.test(x)).length);
    const isQ = (x) => /[？?]$/.test(x);
    const isClaim = (x) => R.claim.test(x) || R.concl.test(x);
    let qa = 0, qn = 0, cc0 = 0, cr0 = 0;
    for (let i = 0; i < S2.length - 1; i++) {
      if (isQ(S2[i])) { qn++; if (/^(答えは|それは|なぜなら|もちろん|いいえ|いや|はい|否|違う|結論から|理由は)/.test(S2[i + 1])) qa++; }
      if (R.concHead.test(S2[i]) || R.concBody.test(S2[i])) { cc0++; if (R.adv.test(S2[i + 1]) || /(が|けれど|ものの)、/.test(S2[i])) cr0++; }
    }
    const paras = raw.split(/\n\s*\n/).map((p) => (p.match(/[^。！？!?\n]+[。！？!?]*/g) || []).map((x) => x.trim()).filter(Boolean)).filter((p) => p.length);
    const first = paras.map((p) => p[0]), lastS = paras.map((p) => p[p.length - 1]);
    const prt = (arr, f) => (arr.length ? arr.filter(f).length / arr.length : 0);
    const pLast = paras.length ? paras[paras.length - 1] : [];
    F["論述の表現"] = {
      "理由前置(ので・ため、)の文の率": rt(R.reasonFront), "理由後置(からだ・ためだ)の文の率": rt(R.reasonBack),
      "文頭の理由提示(なぜなら等)率": rt(R.reasonHead), "文頭の結論標識率": rt(R.concl),
      "文頭の譲歩語率": rt(R.concHead), "譲歩構文(かもしれないが)の文の率": rt(R.concBody),
      "譲歩の後に逆接で主張へ移る率": cc0 ? cr0 / cc0 : 0, "先回り反論の文の率": rt(R.preempt),
      "疑問文の率": rt(/[？?]$/), "疑問の直後が答えの率": qn ? qa / qn : 0, "文頭の例示率": rt(R.ex),
      "主張表現の文の率": rt(R.claim), "引用括弧を含む文の率": rt(R.quote), "伝聞・出典表現/千字": per(R.hear),
      "数量・日付表現/千字": per(R.num), "一人称+過去の文の率": rt(R.firstPast),
      "否認表現/千字": per(R.denial), "正当化・意図表現/千字": per(R.justify),
      "謝罪・自責語/千字": per(R.sorry), "他者非難語/千字": per(R.blame), "被害・苦痛表現/千字": per(R.harm),
      "段落冒頭が結論標識の率": prt(first, (x) => R.concl.test(x)), "段落冒頭が例示の率": prt(first, (x) => R.ex.test(x)),
      "段落冒頭が逆接の率": prt(first, (x) => R.adv.test(x)), "段落冒頭が疑問の率": prt(first, isQ),
      "段落冒頭が主張的な率": prt(first, isClaim), "段落末が主張的な率": prt(lastS, isClaim),
      "冒頭段落が主張的(頭括)": paras.length && (isClaim(paras[0][0]) || isClaim(paras[0][paras[0].length - 1])) ? 1 : 0,
      "最終段落が主張的(尾括)": pLast.length && (isClaim(pLast[0]) || isClaim(pLast[pLast.length - 1])) ? 1 : 0,
      "段落内の文数(平均)": avg(paras.map((p) => p.length)),
    };
    const roleOf = (x) => (isQ(x) ? "問" : R.concHead.test(x) || R.concBody.test(x) ? "譲" : R.preempt.test(x) ? "先"
      : R.reasonHead.test(x) || R.reasonBack.test(x) || R.reasonFront.test(x) ? "理" : R.concl.test(x) ? "結" : R.ex.test(x) ? "例"
      : R.quote.test(x) || R.hear.test(x) ? "引" : R.denial.test(x) ? "否" : R.sorry.test(x) ? "謝" : R.claim.test(x) ? "主" : R.adv.test(x) ? "逆" : "述");
    // 人称・言い切り(正規表現のみ)
    {
      const c = (re) => (body.match(re) || []).length;
      const pr = { "私": /私(?!立|的|生活|物)/g, "わたし": /わたし/g, "僕": /僕|ぼく/g, "俺": /俺|おれ/g, "自分": /自分/g, "筆者・管理人": /筆者|管理人|当方|小生|当ブログ/g, "我々": /我々|私たち|わたしたち|僕ら|私達/g };
      const hs = { "断定": /(である|に違いない|間違いない|明らかだ|明白|断言|言うまでもない|当然)/g, "ぼかし": /(かもしれ|でしょう|のではないか|ではないでしょうか|と思(い|う|われ)|ような気|と考え|可能性)/g, "否定・反論": /(ではありません|ではない|わけがない|事実無根|誤解|デマ|根拠(が)?(ない|なし)|ありえない|あり得ない)/g, "擁護・評価": /(素晴らしい|立派|尊敬|誠実|信頼|感謝|応援|支持|人格者|尽力|貢献)/g, "批判・攻撃": /(批判|非難|中傷|攻撃|叩|悪意|偏見|捏造|嘘|ウソ|許せ|問題視)/g, "引用・伝聞": /(によると|とのこと|らしい|という話|と言われ|と報じ|報道|発表|公式)/g, "呼びかけ": /(皆さん|みなさん|皆様|読者|あなた|ください|ませんか|でしょうか)/g, "疑問": /[？?]/g };
      const o = {};
      for (const [n, re] of Object.entries(pr)) o[`一人称「${n}」/千字`] = Math.log1p(k(c(re)));
      const ptot = Object.values(pr).reduce((a, re) => a + c(re), 0);
      o["一人称の総数/千字"] = Math.log1p(k(ptot));
      for (const [n, re] of Object.entries(hs)) o[`${n}/千字`] = Math.log1p(k(c(re)));
      const a = c(hs["断定"]), b = c(hs["ぼかし"]);
      o["断定/(断定+ぼかし)"] = a + b ? a / (a + b) : 0.5;
      const e = c(hs["擁護・評価"]), f = c(hs["批判・攻撃"]);
      const o2 = { "擁護・評価/千字": o["擁護・評価/千字"], "批判・攻撃/千字": o["批判・攻撃/千字"], "擁護/(擁護+批判)": e + f ? e / (e + f) : 0.5 };
      delete o["擁護・評価/千字"]; delete o["批判・攻撃/千字"];
      F["人称・言い切り"] = o; F["立場・評価の語"] = o2;
    }
    Object.defineProperty(F, "__roles", { value: S2.map(roleOf), enumerable: false });
    return F;
  }

  // ---- 形態素解析(Sudachi + SudachiDict、A単位。品詞は UniDic の体系)による観点 ----
  const SMALL = "ァィゥェォャュョヮ";
  const kata = (t) => t.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const VOW = { a: "アカサタナハマヤラワガザダバパァャヮ", i: "イキシチニヒミリギジヂビピィ", u: "ウクスツヌフムユルグズヅブプゥュヴ", e: "エケセテネヘメレゲゼデベペェ", o: "オコソトノホモヨロヲゴゾドボポォョ" };
  const vowelOf = (ch) => { for (const v in VOW) if (VOW[v].includes(ch)) return v; return ch === "ン" ? "n" : ch === "ッ" ? "q" : null; };
  const moraOf = (r) => { let n = 0; for (const ch of r) if (!SMALL.includes(ch)) n++; return n; };
  // 形式名詞(UniDic では普通名詞に含まれるため、見出し語で判定する)
  const KEISHIKI = new Set(["こと", "事", "もの", "物", "ため", "為", "ところ", "所", "わけ", "訳", "はず", "筈", "とき", "時", "うち", "内", "ほう", "方", "まま", "儘", "つもり", "積もり", "ほか", "外"]);
  const bfOf = (t) => (t.basic_form && t.basic_form !== "*" ? t.basic_form : t.surface_form);
  const isSym = (t) => t.pos === "補助記号" || t.pos === "記号" || t.pos === "空白";
  const isTouten = (t) => isSym(t) && (t.pos_detail_1 === "読点" || /^[、，,]$/.test(t.surface_form));
  const isKuten = (t) => isSym(t) && (t.pos_detail_1 === "句点" || /^[。．！？!?]$/.test(t.surface_form));
  const isNounish = (t) => t.pos === "名詞" || t.pos === "代名詞" || (t.pos === "形状詞" && t.pos_detail_1 === "一般");
  // 付属語・機能的な語: 助詞・助動詞・接尾辞・助動詞語幹、「て・で」に続く補助用言、形式名詞
  const isFuncTok = (t) => t.fn === true;
  function markFunc(T) {
    for (let i = 0; i < T.length; i++) {
      const t = T[i], prev = T[i - 1];
      t.fn = t.pos === "助詞" || t.pos === "助動詞" || t.pos === "接尾辞" || t.pos_detail_1 === "助動詞語幹" ||
        ((t.pos === "動詞" || t.pos === "形容詞") && t.pos_detail_1 === "非自立可能" && !!prev && prev.pos === "助詞" && /^(て|で)$/.test(prev.surface_form)) ||
        (t.pos === "名詞" && t.pos_detail_1 === "普通名詞" && KEISHIKI.has(bfOf(t)));
    }
    return T;
  }
  function readingOf(t) {
    if (isSym(t)) return "";
    const r = t.reading && t.reading !== "*" ? t.reading : null;
    if (r) return r;
    const sf = t.surface_form;
    if (/^[ぁ-ヿ]+$/.test(sf)) return kata(sf);
    return "ア".repeat((sf.match(/[一-鿿々]/g) || []).length * 2); // 読みの分からない漢字語は1字2拍で推定
  }
  // Sudachi の形態素を、この中で使う形にそろえる
  const fromSudachi = (m) => { const p = m.poses || []; return { surface_form: m.surface, pos: p[0], pos_detail_1: p[1], pos_detail_2: p[2], pos_detail_3: p[3], conjugated_type: p[4], conjugated_form: p[5], basic_form: m.dictionary_form, normalized_form: m.normalized_form, reading: m.reading_form }; };
  // ユーザー辞書: 登録した語は、形態素解析の前に文章から切り出して、1つの語として扱う
  const UPOS = { "人名": ["名詞", "固有名詞", "人名", "一般"], "姓": ["名詞", "固有名詞", "人名", "姓"], "名": ["名詞", "固有名詞", "人名", "名"], "地名": ["名詞", "固有名詞", "地名", "一般"], "組織名": ["名詞", "固有名詞", "一般", "一般"], "固有名詞": ["名詞", "固有名詞", "一般", "一般"], "普通名詞": ["名詞", "普通名詞", "一般", "*"], "サ変名詞": ["名詞", "普通名詞", "サ変可能", "*"], "形状詞": ["形状詞", "一般", "*", "*"] };
  let UDICT = [], URE = null, USIG = "";
  function setUserDict(list) {
    const seen = new Set();
    UDICT = (list || []).map((x) => ({ w: String(x.w || "").trim(), r: kata(String(x.r || "").trim()), p: UPOS[x.p] ? x.p : "固有名詞" })).filter((x) => x.w && !/\s/.test(x.w) && !seen.has(x.w) && seen.add(x.w));
    UDICT.sort((a, b) => b.w.length - a.w.length || (a.w < b.w ? -1 : 1));
    URE = UDICT.length ? new RegExp("(" + UDICT.map((x) => x.w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")") : null;
    USIG = UDICT.length ? UDICT.map((x) => x.w + "\u0001" + x.r + "\u0001" + x.p).join("\u0002") : "";
    cache.clear();
  }
  const uTok = (w) => { const x = UDICT.find((y) => y.w === w), p = UPOS[x.p]; return { surface: w, poses: [...p, "*", "*"], dictionary_form: w, normalized_form: w, reading_form: x.r || (/^[ぁ-ヿー]+$/.test(w) ? kata(w) : "*") }; };
  const eTok = (c) => ({ surface: c, poses: ["補助記号", "一般", "*", "*", "*", "*"], dictionary_form: c, normalized_form: c, reading_form: "*" });   // カスタム絵文字は1つの記号
  function tokenizeText(text) {
    const T = [];
    for (const ch of text.replace(/\r\n?/g, "\n").split(/(?<=[。！？!?\n])/)) {
      const t = ch.trim(); if (!t) continue;
      const ms = [];
      const tk = (seg) => { for (const q of seg.split(/([\ue000-\uf8ff])/)) { if (!q) continue; if (/^[\ue000-\uf8ff]$/.test(q)) ms.push(eTok(q)); else ms.push(...TK(q)); } };
      if (URE) { for (const seg of t.split(URE)) { if (!seg) continue; if (UDICT.some((x) => x.w === seg)) ms.push(uTok(seg)); else tk(seg); } } else tk(t);
      for (const m of ms) { const k = fromSudachi(m); if (k.pos === "空白" || !k.surface_form || /^\s+$/.test(k.surface_form)) continue; T.push(k); }
    }
    return markFunc(T);
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const sdev = (a) => { const m = avg(a); return a.length ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) : 0; };
  const cvar = (a) => (avg(a) ? sdev(a) / avg(a) : 0);

  function addMorph(F, text) {
    const T = tokenizeText(text);
    const C = T.filter((t) => !isSym(t)), nC = Math.max(C.length, 1);
    const cnt = (f) => C.filter(f).length;

    // 品詞の構成
    const P = {};
    for (const p of ["名詞", "代名詞", "動詞", "形容詞", "形状詞", "副詞", "助詞", "助動詞", "接続詞", "連体詞", "感動詞", "接頭辞", "接尾辞"]) P[`品詞:${p}率`] = cnt((t) => t.pos === p) / nC;
    for (const [nm, f] of [["普通名詞(一般)", (t) => t.pos_detail_1 === "普通名詞" && t.pos_detail_2 === "一般" && !t.fn], ["サ変可能", (t) => t.pos_detail_2 === "サ変可能"],
      ["形状詞可能", (t) => /形状詞可能$/.test(t.pos_detail_2 || "")], ["副詞可能", (t) => t.pos_detail_2 === "副詞可能"], ["助数詞可能", (t) => t.pos_detail_2 === "助数詞可能"],
      ["固有名詞", (t) => t.pos_detail_1 === "固有名詞"], ["数詞", (t) => t.pos_detail_1 === "数詞"], ["形式名詞", (t) => t.fn]])
      P[`名詞:${nm}率`] = cnt((t) => t.pos === "名詞" && f(t)) / nC;
    for (const d of ["格助詞", "係助詞", "副助詞", "接続助詞", "終助詞", "準体助詞"]) P[`助詞:${d}率`] = cnt((t) => t.pos === "助詞" && t.pos_detail_1 === d) / nC;
    P["動詞:自立の割合"] = share(cnt((t) => t.pos === "動詞" && !t.fn), cnt((t) => t.pos === "動詞" && t.fn));
    P["名詞/(動詞+形容詞)"] = share(cnt((t) => t.pos === "名詞"), cnt((t) => t.pos === "動詞" || t.pos === "形容詞"));
    P["助詞/(助詞+名詞)"] = share(cnt((t) => t.pos === "助詞"), cnt((t) => t.pos === "名詞"));
    P["自立語率"] = cnt((t) => !isFuncTok(t)) / nC;
    const aux = C.filter((t) => t.pos === "助動詞");
    for (const w of ["た", "だ", "ない", "ます", "です", "れる", "られる", "せる", "させる", "ぬ", "ず", "たい", "らしい", "べし", "まい", "てる"])
      P[`助動詞「${w}」の割合`] = aux.length ? aux.filter((t) => bfOf(t) === w).length / aux.length : 0;
    for (const w of ["よう", "そう", "みたい"]) P[`助動詞語幹「${w}」率`] = cnt((t) => t.pos_detail_1 === "助動詞語幹" && bfOf(t) === w) / nC;
    const cj = C.filter((t) => t.conjugated_form && t.conjugated_form !== "*");
    for (const f of ["終止形-一般", "連体形-一般", "連用形-一般", "連用形-促音便", "連用形-イ音便", "連用形-撥音便", "連用形-ニ", "未然形-一般", "意志推量形", "仮定形-一般", "命令形", "語幹-一般"])
      P[`活用形「${f}」の割合`] = cj.length ? cj.filter((t) => t.conjugated_form === f).length / cj.length : 0;
    F["品詞の構成"] = P;

    // 呼称・敬称: だれをどう呼ぶか(人名のあとに何が付くか)
    {
      const HON = { "さん": /^(さん|サン)$/, "様・さま": /^(様|さま)$/, "氏": /^氏$/, "先生": /^(先生|せんせい)$/, "くん・ちゃん": /^(君|くん|ちゃん|たん)$/, "殿": /^殿$/ };
      const ROLE = /^(代表|社長|会長|議員|監督|教授|部長|市長|知事|大臣|総理|理事|院長|校長|弁護士|選手|代表理事|会長職)$/;
      const k = (n) => (n / nC) * 1000;
      const CRIM = /^(容疑者|被告|被告人|被疑者|犯人|加害者|受刑者|前科者|犯罪者|悪人|逮捕者)$/, DISS = /^(奴|野郎|やつ|ヤツ|輩|あいつ|こいつ|クズ|ゴミ|バカ|馬鹿)$/, LOVE = /^(先生|師匠|恩人|人格者|善人|名士|功労者|リーダー)$/, ABS = /^(男|女|人物|人|者|方|本人|当人)$/;
      const names = [], seen = new Map();
      for (let i = 0; i < T.length; i++) {
        const t = T[i];
        if (t.pos === "名詞" && t.pos_detail_1 === "固有名詞" && t.pos_detail_2 === "人名") {
          // 連続する人名(姓・名)を1件にまとめる(接尾辞の「さん」等は含めない)
          const isNm = (x) => x && x.pos === "名詞" && x.pos_detail_1 === "固有名詞" && x.pos_detail_2 === "人名";
          if (i > 0 && isNm(T[i - 1])) continue;
          let j = i + 1; while (j < T.length && isNm(T[j])) j++;
          let nx = T[j] ? T[j].surface_form : "", nx2 = T[j + 1] ? T[j + 1].surface_form : "";
          let kind = "なし";
          for (const [n, re] of Object.entries(HON)) if (re.test(nx)) kind = n;
          if (kind === "なし" && (ROLE.test(nx) || ROLE.test(nx + nx2))) kind = "役職";
          const nm = T.slice(i, j).map((x) => x.surface_form).join("");
          const bf = i > 0 && (T[i - 1].pos === "名詞" || T[i - 1].pos === "代名詞") && !T[i - 1].fn ? T[i - 1].surface_form : "";
          let q = j; if (/^(という|といふ|と言う|とかいう|なる)$/.test(nx + nx2) || nx === "という") q = j + (nx === "という" ? 1 : 2);
          const cand = [nx, nx + nx2, T[q] ? T[q].surface_form : "", T[q] && T[q + 1] ? T[q].surface_form + T[q + 1].surface_form : ""].filter((w) => w && !/[、。，．,.！？!?「」『』（）()\s]/.test(w));
          const lab = [bf, ...cand].filter((w) => CRIM.test(w) || DISS.test(w) || LOVE.test(w) || ABS.test(w) || ROLE.test(w) || /^(さん|様|さま|氏|殿|君|くん|ちゃん)$/.test(w));
          names.push({ nm, kind, bf, nx, labs: lab }); seen.set(nm, (seen.get(nm) || 0) + 1);
        }
      }
      const nN = names.length, ct = (kd) => names.filter((x) => x.kind === kd).length;
      const o = {
        "人名の登場/千字(log)": Math.log1p(k(nN)), "人名の種類数/千字(log)": Math.log1p(k(seen.size)),
        "人名に敬称が付く率": nN ? 1 - ct("なし") / nN : 0.5,
        "人名の呼び捨て率": nN ? ct("なし") / nN : 0.5,
        "最頻の人名が全体に占める率": nN ? Math.max(...seen.values()) / nN : 0,
      };
      const hasL = (re) => names.filter((x) => x.labs.some((w) => re.test(w))).length;
      o["人名に罪責語(容疑者・被告・犯人等)が付く率"] = nN ? hasL(CRIM) / nN : 0;
      o["人名に蔑称(奴・野郎等)が付く率"] = nN ? hasL(DISS) / nN : 0;
      o["人名に敬愛称(先生・恩人等)が付く率"] = nN ? hasL(LOVE) / nN : 0;
      o["人名に抽象称(男・女・人物・本人)が付く率"] = nN ? hasL(ABS) / nN : 0;
      o["人名の直前に名詞(肩書・属性)が付く率"] = nN ? names.filter((x) => x.bf).length / nN : 0;
      o["罪責語/千字(log)"] = Math.log1p(k(C.filter((t) => CRIM.test(t.surface_form)).length));
      o["蔑称/千字(log)"] = Math.log1p(k(C.filter((t) => DISS.test(t.surface_form)).length));
      Object.defineProperty(F, "__names", { value: names, enumerable: false });
      for (const n of [...Object.keys(HON), "役職"]) o[`人名+${n}の率`] = nN ? ct(n) / nN : 0;
      // 人名ごとの敬称の揺れ(同じ人物を呼び捨てとさん付けで混ぜるか)
      let mix = 0, multi = 0;
      for (const [nm, c0] of seen) if (c0 >= 2) { multi++; if (new Set(names.filter((x) => x.nm === nm).map((x) => x.kind)).size > 1) mix++; }
      o["複数回出る人名で敬称が揺れる率"] = multi ? mix / multi : 0;
      const sf = (re) => C.filter((t) => re.test(t.surface_form)).length;
      const third = sf(/^(彼|彼女|あの人|その人|あの方|その方|同氏|本人|当人|あちら|あいつ|奴)$/), second = sf(/^(あなた|貴方|あんた|君|お前|貴殿|皆さん|みなさん|皆様)$/);
      o["三人称(彼・本人・同氏…)/千字(log)"] = Math.log1p((third / nC) * 1000); o["二人称・呼びかけ/千字(log)"] = Math.log1p((second / nC) * 1000);
      o["「〜さん」をつける名詞(人名以外)/千字(log)"] = Math.log1p(((C.filter((t, i) => /^(さん|様)$/.test(t.surface_form) && i > 0 && C[i - 1].pos === "名詞" && C[i - 1].pos_detail_2 !== "人名").length) / nC) * 1000);
      o["組織名・固有名詞(人名以外)/千字(log)"] = Math.log1p((cnt((t) => t.pos === "名詞" && t.pos_detail_1 === "固有名詞" && t.pos_detail_2 !== "人名") / nC) * 1000);
      F["呼称・敬称"] = o;
    }

    // 評価語の結びつき: 固有名詞(人名・組織・地名)と同じ文で結びつく評価語
    {
      const EVN = /(誠実|立派|尊敬|信頼|人格|善良|優し|素晴|偉大|尽力|貢献|感謝|応援|支持|真摯|正義|正当|潔白|無罪|悪質|卑劣|最低|犯罪|悪人|嘘|不誠実|無責任|迷惑|問題|非難|批判|中傷|攻撃|容疑|逮捕|有罪|冤罪|違法|不当|被害|加害|卑怯|極悪|凶悪|悪意|害悪|最悪|crazy)/;
      const POSW = /(誠実|立派|尊敬|信頼|人格|善良|優し|素晴|偉大|尽力|貢献|感謝|応援|支持|真摯|正義|正当|潔白|無罪|良い|よい|いい|凄|すご|美し|賢|強|頼も)/, NEGW = /(悪質|卑劣|最低|犯罪|悪人|嘘|不誠実|無責任|迷惑|非難|批判|中傷|攻撃|容疑|逮捕|有罪|違法|不当|加害|卑怯|極悪|凶悪|悪意|害悪|最悪|悪い|ひど|酷|ダメ|駄目|汚|怖|嫌)/;
      const evKind = (t) => (t.pos === "形容詞" && !t.fn ? "形容詞" : t.pos === "形状詞" && t.pos_detail_1 === "一般" ? "形容動詞" : (t.pos === "名詞" || t.pos === "動詞") && !t.fn && EVN.test(bfOf(t)) ? "名詞動詞" : null);
      const isPN = (t) => t.pos === "名詞" && t.pos_detail_1 === "固有名詞";
      const pairs = []; let sent = [];
      const flush = () => {
        const toks = sent; sent = [];
        const nouns = []; for (let i = 0; i < toks.length; i++) if (isPN(toks[i])) { let j = i; while (j + 1 < toks.length && isPN(toks[j + 1])) j++; nouns.push({ i, j, cls: toks[i].pos_detail_2 === "人名" ? "人名" : "他固有", nm: toks.slice(i, j + 1).map((x) => x.surface_form).join("") }); i = j; }
        if (!nouns.length) return;
        for (const nn of nouns) {
          let hit = 0;
          for (let k = Math.max(0, nn.i - 10); k <= Math.min(toks.length - 1, nn.j + 10); k++) {
            if (k >= nn.i && k <= nn.j) continue;
            const kind = evKind(toks[k]); if (!kind) continue;
            const ev = bfOf(toks[k]); hit++;
            pairs.push({ cls: nn.cls, nm: nn.nm, ev, kind, rel: k < nn.i ? "前" : "後", d: k < nn.i ? nn.i - k : k - nn.j, pol: POSW.test(ev) ? 1 : NEGW.test(ev) ? -1 : 0 });
          }
          nn.hit = hit; pairs.push({ cls: nn.cls, nm: nn.nm, ev: null, hit });
        }
      };
      for (const t of T) { sent.push(t); if (isKuten(t)) flush(); }
      flush();
      const mentions = pairs.filter((p) => p.ev === null), links = pairs.filter((p) => p.ev !== null);
      const mp = mentions.filter((p) => p.cls === "人名"), mo = mentions.filter((p) => p.cls !== "人名");
      const lp = links.filter((p) => p.cls === "人名");
      const cp = (a) => a.filter((p) => p.pol > 0).length, cn = (a) => a.filter((p) => p.pol < 0).length;
      const uniq = new Set(lp.map((p) => p.ev)).size;
      F["評価語の結びつき"] = {
        "人名に評価語が付く率": mp.length ? mp.filter((p) => p.hit > 0).length / mp.length : 0,
        "他の固有名詞に評価語が付く率": mo.length ? mo.filter((p) => p.hit > 0).length / mo.length : 0,
        "人名1回あたりの評価語数": mp.length ? lp.length / mp.length : 0,
        "人名の評価語:肯定の割合": cp(lp) + cn(lp) ? cp(lp) / (cp(lp) + cn(lp)) : 0.5,
        "人名の評価語:極性が判る率": lp.length ? (cp(lp) + cn(lp)) / lp.length : 0,
        "人名の評価語:形容詞の割合": lp.length ? lp.filter((p) => p.kind === "形容詞").length / lp.length : 0,
        "人名の評価語:形容動詞の割合": lp.length ? lp.filter((p) => p.kind === "形容動詞").length / lp.length : 0,
        "人名の評価語:名詞・動詞の割合": lp.length ? lp.filter((p) => p.kind === "名詞動詞").length / lp.length : 0,
        "人名の評価語が前に来る割合": lp.length ? lp.filter((p) => p.rel === "前").length / lp.length : 0.5,
        "人名の評価語の平均距離(語)": lp.length ? lp.reduce((a, p) => a + p.d, 0) / lp.length : 0,
        "人名の評価語の種類/総数": lp.length ? uniq / lp.length : 0,
      };
      Object.defineProperty(F, "__col", { value: links.map((p) => `${p.cls}|${p.rel}|${p.ev}`), enumerable: false });
      Object.defineProperty(F, "__colS", { value: links, enumerable: false });
    }

    // 語彙の豊富さ(文章の長さに左右されにくい指標のみ)
    const lex = C.filter((t) => (["名詞", "代名詞", "動詞", "形容詞", "副詞"].includes(t.pos) || (t.pos === "形状詞" && t.pos_detail_1 === "一般")) && !t.fn);
    const wl = lex.map(bfOf), fq = new Map(); wl.forEach((w) => fq.set(w, (fq.get(w) || 0) + 1));
    const spec = new Map(); for (const v of fq.values()) spec.set(v, (spec.get(v) || 0) + 1);
    let sm = 0; for (const [m, vm] of spec) sm += m * m * vm;
    const Nl = wl.length;
    const W = 100; let mattr = 0;
    if (Nl <= W) mattr = Nl ? new Set(wl).size / Nl : 0;
    else { const c = new Map(); let u = 0, tot = 0, st = 0;
      for (let i = 0; i < Nl; i++) { c.set(wl[i], (c.get(wl[i]) || 0) + 1); if (c.get(wl[i]) === 1) u++;
        if (i >= W) { const o = wl[i - W]; c.set(o, c.get(o) - 1); if (c.get(o) === 0) u--; }
        if (i >= W - 1) { tot += u / W; st++; } }
      mattr = tot / st; }
    let rep = 0; for (let i = 0; i < Nl; i++) if (wl.slice(Math.max(0, i - 10), i).includes(wl[i])) rep++;
    const nouns = C.filter((t) => t.pos === "名詞" && !t.fn);
    const ns2 = Math.max(T.filter(isKuten).length, 1);
    F["語彙の豊富さ"] = {
      "自立語Yule's K": Nl > 1 ? (1e4 * (sm - Nl)) / (Nl * Nl) : 0,
      "自立語MATTR(100)": mattr,
      "自立語の近接反復率(10語以内)": Nl ? rep / Nl : 0,
      "自立語の平均長(字)": avg(lex.map((t) => t.surface_form.length)),
      "カタカナ語率": cnt((t) => /^[゠-ヿ]+$/.test(t.surface_form)) / nC,
      "漢字のみの名詞(2字以上)率": nouns.length ? nouns.filter((t) => /^[一-鿿々]{2,}$/.test(t.surface_form)).length / nouns.length : 0,
      "文あたり語数": nC / ns2,
    };

    // 読点と文節(文節は付属語の切れ目からの近似)
    const bun = []; const segB = [], sentB = []; let cur = null, prev = null, segC = 0, sentC = 0;
    for (const t of T) {
      if (isSym(t)) {
        if (cur) { bun.push(cur); cur = null; }
        if (isTouten(t) || isKuten(t)) { if (segC) segB.push(segC); segC = 0; }
        if (isKuten(t)) { if (sentC) sentB.push(sentC); sentC = 0; }
        prev = t; continue;
      }
      const fn = isFuncTok(t); let split = false;
      if (!cur) split = true;
      else if (!fn) split = isFuncTok(prev) || (prev.pos !== "接頭辞" && !(isNounish(prev) && isNounish(t)) && !(prev.pos === "名詞" && prev.pos_detail_2 === "サ変可能" && t.pos === "動詞" && /^(する|出来る|できる)$/.test(bfOf(t))));
      if (split) { if (cur) bun.push(cur); cur = { len: 0 }; segC++; sentC++; }
      cur.len += t.surface_form.length; prev = t;
    }
    if (cur) bun.push(cur); if (segC) segB.push(segC); if (sentC) sentB.push(sentC);
    const tt = []; for (let i = 0; i < T.length; i++) if (isTouten(T[i])) tt.push(i);
    const nT = Math.max(tt.length, 1);
    const pcls = (t) => (t.pos === "助詞" ? `助詞:${t.pos_detail_1}` : t.pos);
    const B = {
      "文節長(字)の平均": avg(bun.map((b) => b.len)), "文節長のばらつき": sdev(bun.map((b) => b.len)),
      "文あたり文節数": avg(sentB),
      "区切り区間の文節数(平均)": avg(segB), "区切り区間の文節数の変動係数": cvar(segB),
      "区切り区間が1〜2文節の率": segB.length ? segB.filter((n) => n <= 2).length / segB.length : 0,
      "区切り区間が4文節以上の率": segB.length ? segB.filter((n) => n >= 4).length / segB.length : 0,
      "読点が文節の途中にある率": tt.filter((i) => T[i + 1] && !isSym(T[i + 1]) && isFuncTok(T[i + 1])).length / nT,
    };
    for (const n of ["名詞", "代名詞", "動詞", "形容詞", "形状詞", "副詞", "接続詞", "助動詞", "接尾辞", "助詞:接続助詞", "助詞:格助詞", "助詞:係助詞", "助詞:副助詞", "助詞:終助詞", "助詞:準体助詞"])
      B[`読点直前:${n}率`] = tt.filter((i) => i > 0 && pcls(T[i - 1]) === n).length / nT;
    for (const w of ["は", "が", "て", "で", "に", "を", "と", "も", "し", "ば", "ので", "から", "けど", "けれど", "ながら", "ため"])
      B[`読点直前「${w}」率`] = tt.filter((i) => i > 0 && T[i - 1].surface_form === w).length / nT;
    for (const n of ["名詞", "代名詞", "動詞", "形容詞", "形状詞", "副詞", "接続詞", "連体詞", "接頭辞", "助詞", "助動詞"])
      B[`読点直後:${n}率`] = tt.filter((i) => T[i + 1] && T[i + 1].pos === n).length / nT;
    F["読点と文節"] = B;

    // 拍(モーラ)のリズム
    const segM = [], sentM = [], tails = []; let sm2 = 0, ss2 = 0, tot = 0, nq = 0, nn = 0, nl = 0, ny = 0, lastR = "";
    const endV = { a: 0, i: 0, u: 0, e: 0, o: 0, n: 0 }; let endN = 0;
    for (const t of T) {
      if (isSym(t)) {
        if (isTouten(t) || isKuten(t)) { if (sm2) segM.push(sm2); sm2 = 0; }
        if (isKuten(t)) {
          if (ss2) sentM.push(ss2); ss2 = 0;
          if (lastR) { endN++; let k = lastR.length - 1, v = vowelOf(lastR[k]); while (v === null && k > 0 && lastR[k] === "ー") { k--; v = vowelOf(lastR[k]); } if (v && endV[v] !== undefined) endV[v]++; tails.push(lastR.slice(-2)); }
          lastR = "";
        }
        continue;
      }
      const r = readingOf(t), m = moraOf(r); sm2 += m; ss2 += m; tot += m;
      for (const ch of r) { if (ch === "ッ") nq++; else if (ch === "ン") nn++; else if (ch === "ー") nl++; else if ("ャュョ".includes(ch)) ny++; }
      if (r) lastR = r;
    }
    if (sm2) segM.push(sm2); if (ss2) sentM.push(ss2);
    const sr = (a) => (a.length ? a : [0]);
    const frac = (f) => (segM.length ? segM.filter(f).length / segM.length : 0);
    const M = {
      "区切り区間の拍数(平均)": avg(segM), "区切り区間の拍数の変動係数": cvar(segM),
      "区切り区間が5拍の率": frac((n) => n === 5), "区切り区間が7拍の率": frac((n) => n === 7),
      "区切り区間が5か7拍の率": frac((n) => n === 5 || n === 7), "区切り区間が4〜8拍の率": frac((n) => n >= 4 && n <= 8),
      "文の拍数(平均)": avg(sentM), "文の拍数の変動係数": cvar(sentM),
      "拍/文字比": tot / Math.max(norm(text).length, 1),
      "促音率": nq / Math.max(tot, 1), "撥音率": nn / Math.max(tot, 1), "長音率": nl / Math.max(tot, 1), "拗音率": ny / Math.max(tot, 1),
      "特殊拍率(促・撥・長)": (nq + nn + nl) / Math.max(tot, 1),
      "隣接文の文末2拍が同じ率": tails.length > 1 ? tails.slice(1).filter((x, i) => x === tails[i]).length / (tails.length - 1) : 0,
      "隣接する自立語の語頭拍が同じ率": lex.length > 1 ? lex.slice(1).filter((t, i) => readingOf(t)[0] && readingOf(t)[0] === readingOf(lex[i])[0]).length / (lex.length - 1) : 0,
    };
    for (const [v, nm] of [["a", "ア"], ["i", "イ"], ["u", "ウ"], ["e", "エ"], ["o", "オ"], ["n", "ン"]]) M[`文末の音:${nm}率`] = endN ? endV[v] / endN : 0;
    F["拍のリズム"] = M;

    // 並びの特徴(品詞列・機能語列)
    const pos = T.map((t) => (isSym(t) ? `${t.pos}:${t.pos_detail_1}` : t.fn && t.pos === "名詞" ? "名詞:形式" : t.pos + (t.pos_detail_1 && t.pos_detail_1 !== "*" ? ":" + t.pos_detail_1 : "")));
    const func = T.filter((t) => (isSym(t) ? isTouten(t) || isKuten(t) : ["助詞", "助動詞", "接続詞", "連体詞", "副詞", "感動詞"].includes(t.pos) || t.pos_detail_1 === "助動詞語幹"))
      .map((t) => (isSym(t) ? (isTouten(t) ? "、" : "。") : bfOf(t)));
    const kindOf = (t) => (t.fn ? null : t.pos === "名詞" ? (t.pos_detail_1 === "固有名詞" ? "固有名詞" : t.pos_detail_1 === "普通名詞" ? "名詞" : null)
      : t.pos === "形状詞" && t.pos_detail_1 === "一般" ? "名詞" : t.pos === "動詞" ? "動詞" : t.pos === "形容詞" ? "形容詞" : t.pos === "副詞" ? "副詞" : null);
    const lexw = [];
    for (const t of C) { const kd = kindOf(t), w = bfOf(t); if (kd && !/^[ぁ-ゖ]$/.test(w)) lexw.push({ w, k: kd }); }
    const sents = [new Set()];
    for (const t of T) { if (isKuten(t)) { sents.push(new Set()); continue; } const kd = kindOf(t), w = bfOf(t); if (kd && !/^[ぁ-ゖ]$/.test(w)) sents[sents.length - 1].add(kd + "\u0001" + w); }
    Object.defineProperty(F, "__sent", { value: sents.map((x) => [...x]).filter((x) => x.length > 1), enumerable: false });
    Object.defineProperty(F, "__lex", { value: lexw, enumerable: false });
    Object.defineProperty(F, "__tok", { value: { pos, func }, enumerable: false });
  }

  function features(text) {
    if (FZF.has(text)) return FZF.get(text);
    const key = (TK ? "m:" + USIG + "\u0003" : "p:") + text;
    if (cache.has(key)) return cache.get(key);
    const F = baseFeatures(text);
    if (TK) { try { addMorph(F, text); } catch (e) { /* 解析に失敗した場合は基本観点のみ */ } }
    cache.set(key, F);
    return F;
  }

  function seqDist(seqs, orders, K) {
    const P = seqs.map((s) => {
      const c = new Map(), tot = {};
      for (const n of orders) { tot[n] = Math.max(s.length - n + 1, 1); for (let i = 0; i + n <= s.length; i++) { const g = n + "\u0001" + s.slice(i, i + n).join("|"); c.set(g, (c.get(g) || 0) + 1); } }
      return { c, tot };
    });
    const all = new Map(); P.forEach((p) => { for (const [g, v] of p.c) all.set(g, (all.get(g) || 0) + v); });
    const feats = [...all.entries()].sort((a, b) => b[1] - a[1]).slice(0, K).map((e) => e[0]);
    return zDist(P.map((p) => feats.map((g) => (p.c.get(g) || 0) / p.tot[+g.split("\u0001")[0]])));
  }

  function numFamilyDist(feats, fam) {
    const names = Object.keys(feats[0][fam]).filter((n) => !EXCLI.has(fam + "|" + n));
    return zDist(feats.map((f) => names.map((n) => (n.includes("/千字") ? Math.log1p(f[fam][n]) : f[fam][n]))));
  }

  // ---- ブログ記事の構造解析(HTML / Markdown / プレーンテキスト) ----
  const n1 = (t) => t.replace(/\s+/g, " ").trim();
  const TERM_END = /[。！？!?]$/;
  const NOUNEND = /[一-鿿゠-ヿー]$/;
  const isCaptionLike = (t) => t.length <= 60 && !/\n/.test(t) &&
    (/^(▲|▼|△|▽|↑|↓|※|＊|\*|◆|◇|■|□|図|写真|出典|画像|撮影|\(|（)/.test(t) || (t.length <= 40 && !TERM_END.test(t)));
  function textOf(node) {
    let out = "";
    node.childNodes.forEach((c) => {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1) {
        const tg = c.tagName.toLowerCase();
        if (tg === "br") out += "\n"; else if (!/^(script|style|noscript|svg|img)$/.test(tg)) out += textOf(c);
      }
    });
    return out;
  }
  const clsOf = (el) => ((el.id || "") + " " + ((el.getAttribute && el.getAttribute("class")) || "")).toLowerCase();


  // ---- 強調・装飾(太字・斜体・下線・取消線・文字色・文字サイズ・背景色)の位置 ----
  const EMK = (el) => {
    const k = [], tg = el.tagName.toLowerCase(), st = (el.getAttribute("style") || "").toLowerCase(), link = tg === "a";
    if (/^(strong|b)$/.test(tg) || /font-weight:\s*(bold|[6-9]00)/.test(st)) k.push("太字");
    if (link) return k;
    if (/^(em|i)$/.test(tg) || /font-style:\s*italic/.test(st)) k.push("斜体");
    if (tg === "u" || /text-decoration[^;]*underline/.test(st)) k.push("下線");
    if (/^(s|strike|del)$/.test(tg) || /line-through/.test(st)) k.push("取消線");
    const col = ((st.match(/(?:^|;)\s*color:\s*([^;]+)/) || [])[1] || (tg === "font" ? el.getAttribute("color") : "") || "").trim().replace(/\s+/g, "");
    if (col && !/^(inherit|initial|black|#0{3}|#0{6}|rgb\(0,0,0\))$/.test(col)) k.push("文字色");
    if (/font-size:/.test(st) || (tg === "font" && el.getAttribute("size"))) k.push("文字サイズ");
    if (tg === "mark" || /background(-color)?:\s*(?!transparent|none|inherit|initial|#fff\b|#ffffff|white|rgba?\(255,\s*255,\s*255)/.test(st)) k.push("背景色");
    return k;
  };
  function emphItems(c) {
    const out = [];
    for (const el of [c, ...c.querySelectorAll("*")]) {
      const ks = EMK(el); if (!ks.length) continue;
      const t = textOf(el).replace(/[ \t　]+\n/g, "\n").trim(); if (!t) continue;
      for (const k of ks) out.push({ k, t });
    }
    return out;
  }
  function mergeSp(a) {
    const v = a.map((x) => [x.s, x.e]).sort((p, q) => p[0] - q[0]), o = [];
    for (const x of v) { const l = o[o.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else o.push([x[0], x[1]]); }
    return o.map(([s, e]) => ({ s, e }));
  }
  function sliceEmph(a, from, to) {
    const em = a && a.emph; if (!em) return undefined;
    const cl = (x) => ({ ...x, s: Math.max(x.s, from) - from, e: Math.min(x.e, to) - from });
    return { plain: em.plain, kinds: em.kinds, len: to - from, text: em.text != null ? em.text.slice(from, to) : undefined, kp: em.kp ? em.kp.filter((q) => q >= from && q < to).map((q) => q - from) : kpOf(em.text.slice(from, to)), spans: em.spans.map(cl).filter((x) => x.e > x.s), paras: em.paras.map(cl).filter((x) => x.e > x.s) };
  }
  const kut = (em, x) => (em.kp ? em.kp.some((p) => p >= x.s && p < x.e) : /[。！？!?]/.test(em.text.slice(x.s, x.e)));
  const kpOf = (t) => { const o = [], re = /[。！？!?]/g; let m; while ((m = re.exec(t))) o.push(m.index); return o; };
  function emphFeatures(em, kinds) {
    const L = Math.max(em.len || 1, 1), k = (n) => (n / L) * 1000, out = {}, np = em.paras.length;
    let used = 0;
    for (const kd of kinds) {
      const sp = mergeSp(em.spans.filter((x) => x.k === kd)), n = sp.length;
      if (n) used++;
      const pi = sp.map((x) => em.paras.findIndex((p) => x.s >= p.s && x.s < p.e)), ps = sp.map((x, i) => em.paras[pi[i]] || { s: x.s, e: x.e });
      const rate = (f) => (n ? sp.filter((x, i) => f(x, ps[i], pi[i])).length / n : 0);
      const chars = sp.reduce((a, x) => a + (x.e - x.s), 0);
      out[kd + "の数/千字"] = k(n); out[kd + "の字数割合"] = chars / L; out[kd + "の1か所の平均字数(log)"] = n ? Math.log1p(chars / n) : 0;
      out[kd + "を含む段落の率"] = np ? new Set(pi.filter((i) => i >= 0)).size / np : 0;
      out[kd + "が段落全体の率"] = rate((x, p) => (x.e - x.s) >= 0.9 * Math.max(p.e - p.s, 1));
      out[kd + "が段落の先頭から始まる率"] = rate((x, p) => x.s - p.s <= 1);
      out[kd + "が段落の末尾で終わる率"] = rate((x, p) => p.e - x.e <= 1);
      out[kd + "が文中だけの率"] = rate((x, p) => x.s - p.s > 1 && p.e - x.e > 1);
      out[kd + "に句点を含む率"] = rate((x) => kut(em, x));
      out[kd + "の記事内位置の平均"] = n ? sp.reduce((a, x) => a + x.s / L, 0) / n : 0;
      out[kd + "が最初の段落にある"] = pi.includes(0) ? 1 : 0; out[kd + "が最後の段落にある"] = np && pi.includes(np - 1) ? 1 : 0;
    }
    out["装飾の種類数"] = used;
    return out;
  }
  const emOf = (x) => x.emph || (x.art && x.art.emph) || null;

  function parseHtml(html, titleHint) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const blocks = []; let title = titleHint || "", ended = false;
    const BLOCKQ = "dl,p,div,h1,h2,h3,h4,h5,h6,ul,ol,figure,img,blockquote,table,pre,hr,section,article,main,nav";
    const hasBody = () => blocks.some((b) => b.type === "para" || b.type === "image");
    const imgOf = (im) => ({ type: "image", alt: im.getAttribute("alt") || "" });
    // いいね・シェア・日時・著者欄などの画面部品
    const isChrome = (c) => {
      const t = n1(c.textContent);
      if (c.querySelector("img,h1,h2,h3,h4,h5,h6")) return false;
      if (c.querySelector("button,[role=button]") && t.length < 120) return true;
      if (c.querySelector("time") && t.length < 80) return true;
      return /^(いいね|リブログ|コメント|シェア|ポスト|記事を報告|フォロー)/.test(t) && t.length < 40;
    };
    // ハッシュタグだけが並ぶ要素(記事本文の終わりの目印)
    const isTags = (c) => { const as = [...c.querySelectorAll("a")]; return as.length > 0 && !c.querySelector("p,h1,h2,h3,h4,h5,h6,img") && as.every((x) => /^[#＃]/.test(n1(x.textContent))) && n1(c.textContent).replace(/[#＃][^\s#＃]*/g, "").length < 4; };
    const walk = (el) => {
      for (const c of el.children) {
        if (ended) return;
        const tag = c.tagName.toLowerCase(), cl = clsOf(c);
        if (/^(script|style|noscript|svg|form|button|footer|aside|head|time|dl|template)$/.test(tag)) continue;
        if (tag === "iframe") { if (c.getAttribute("src")) blocks.push({ type: "embed" }); continue; }
        if (isTags(c)) { blocks.push({ type: "tags", n: c.querySelectorAll("a").length }); ended = true; return; }
        if (isChrome(c)) continue;
        if (tag === "nav" || tag === "table-of-contents" || /(^|[\s_-])(toc|table-of-contents)([\s_-]|$)|目次/.test(cl)) {
          if (/パンくず|breadcrumb/i.test((c.getAttribute("aria-label") || "") + cl)) continue;
          blocks.push({ type: "toc", text: n1(c.textContent), items: c.querySelectorAll("li").length }); continue;
        }
        if (/^h[1-6]$/.test(tag)) {
          const t = n1(c.textContent); if (!t) continue;
          if (!title && !hasBody() && (tag === "h1" || (tag === "h2" && c.querySelector("a[href]")))) { title = t; blocks.push({ type: "title", text: t }); }
          else blocks.push({ type: "heading", level: +tag[1], text: t });
          continue;
        }
        if (tag === "img") { blocks.push(imgOf(c)); continue; }
        if (tag === "figure") {
          const im = c.querySelector("img"), bq = c.querySelector("blockquote");
          if (bq) { blocks.push({ type: "quote", text: n1(bq.textContent), source: [...c.children].some((x) => x !== bq && n1(x.textContent)) ? 1 : 0 }); continue; }
          if (im) {
            if ((!title && !hasBody()) || im.getAttribute("alt") === "見出し画像") blocks.push({ type: "hero", alt: im.getAttribute("alt") || "" });
            else {
              blocks.push(imgOf(im));
              const fc = c.querySelector("figcaption") || [...c.children].find((x) => !x.querySelector("img") && x.tagName.toLowerCase() !== "a" && n1(x.textContent));
              if (fc && n1(fc.textContent)) blocks.push({ type: "caption", text: n1(textOf(fc)) });
            }
            continue;
          }
          if (c.querySelector("a[href],iframe")) blocks.push({ type: "embed" });
          continue;
        }
        if (tag === "ul" || tag === "ol") { blocks.push({ type: "list", items: c.querySelectorAll("li").length, text: n1(c.textContent) }); continue; }
        if (tag === "blockquote") { blocks.push({ type: "quote", text: n1(c.textContent), source: 0 }); continue; }
        if (tag === "hr") { blocks.push({ type: "hr" }); continue; }
        if (tag === "table" || tag === "pre") continue;
        const leafy = !c.querySelector(BLOCKQ);
        if (tag === "p" || (leafy && !/^(article|section|main)$/.test(tag))) {
          const imgs = [...c.querySelectorAll("img")];
          const t = textOf(c).replace(/[ \t　]+\n/g, "\n").trim();
          if (!t && !imgs.length) { if (c.querySelector('a[href*="/image-"]')) blocks.push({ type: "image", alt: "" }); else blocks.push({ type: "blank" }); continue; }
          if (!t) { imgs.forEach((im) => blocks.push(imgOf(im))); continue; }
          if (/caption/.test(cl)) { blocks.push({ type: "caption", text: n1(t) }); continue; }
          if (/^https?:\/\/\S+$/.test(t)) { blocks.push({ type: "url" }); continue; }
          blocks.push({ type: "para", text: t, links: c.querySelectorAll("a[href]").length, bold: c.querySelectorAll("strong,b").length, spans: emphItems(c) });
          imgs.forEach((im) => blocks.push(imgOf(im)));
          continue;
        }
        walk(c);
      }
    };
    walk(doc.querySelector("article") || doc.querySelector("main") || doc.body);
    if (!title) { const t = doc.querySelector("title"); if (t && n1(t.textContent)) title = n1(t.textContent); }
    return { blocks, title };
  }

  // markdown内のHTMLタグ(<u>・<mark>・<span style>など)と、見出し・リスト等に残る記号の処理
  const mdInline = (tb, sp) => {
    const attr = (at, n) => { const r = at.match(new RegExp(n + "\\s*=\\s*\"([^\"]*)\"|" + n + "\\s*=\\s*'([^']*)'", "i")); return r ? (r[1] != null ? r[1] : r[2]) : null; };
    let prev;
    do {
      prev = tb;
      tb = tb.replace(/<(b|strong|i|em|u|s|strike|del|mark|span|font)\b([^>]*)>([^<]*?)<\/\1\s*>/gi, (m, tg, at, inner) => {
        if (sp) EMK({ tagName: tg, getAttribute: (n) => attr(at, n) }).forEach((k) => sp.push({ k, t: inner }));
        return inner;
      });
    } while (tb !== prev);
    return tb.replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "");
  };
  const mdStrip = (t) => mdInline(t, null).replace(/(\*\*|__)([^*_]+?)\1/g, "$2").replace(/~~([^~\n]+)~~/g, "$1");
  function parseMd(md, titleHint) {
    const blocks = []; let title = titleHint || "", para = [], list = null, tocNext = false;
    const flushP = () => {
      if (!para.length) return;
      const raw = para.join("\n"), imgs = [...raw.matchAll(/!\[([^\]]*)\]\([^)]*\)/g)], noimg = raw.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
      const links = (noimg.match(/\[[^\]]+\]\([^)]*\)/g) || []).length, bold = (noimg.match(/(\*\*|__)[^*_]+\1/g) || []).length;
      const sp = []; let tb = mdInline(noimg.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"), sp);
      tb = tb.replace(/(\*\*|__)([^*_]+?)\1/g, (m, a, b) => { sp.push({ k: "太字", t: b }); return b; });
      tb = tb.replace(/~~([^~\n]+)~~/g, (m, b) => { sp.push({ k: "取消線", t: b }); return b; });
      tb = tb.replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?!\*)/g, (m, p, b) => { sp.push({ k: "斜体", t: b }); return p + b; });
      const t = tb.replace(/`/g, "").trim();
      sp.sort((a, b) => t.indexOf(a.t) - t.indexOf(b.t));
      if (t) blocks.push({ type: "para", text: t, links, bold, spans: sp });
      imgs.forEach((m) => blocks.push({ type: "image", alt: m[1] })); para = [];
    };
    const flushL = () => { if (list) { blocks.push({ type: list.toc ? "toc" : "list", items: list.n, text: list.t.join(" ") }); list = null; tocNext = false; } };
    for (const line of md.split("\n")) {
      const t = line.trim();
      if (!t) { flushP(); flushL(); continue; }
      const hm = t.match(/^(#{1,6})\s+(.*)$/);
      if (hm) {
        flushP(); flushL();
        const lv = hm[1].length, tx = mdStrip(hm[2].replace(/\s*#+\s*$/, "")).trim();
        if (lv === 1 && !title) { title = tx; blocks.push({ type: "title", text: tx }); }
        else { blocks.push({ type: "heading", level: lv, text: tx }); tocNext = /目次|もくじ|contents|toc/i.test(tx); }
        continue;
      }
      if (/^\[toc\]$/i.test(t)) { flushP(); flushL(); blocks.push({ type: "toc", items: 0, text: "" }); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flushP(); flushL(); blocks.push({ type: "hr" }); continue; }
      const im = t.match(/^!\[([^\]]*)\]\([^)]*\)$/);
      if (im) { flushP(); flushL(); blocks.push({ type: "image", alt: im[1] }); continue; }
      if (/^>\s?/.test(t)) { flushP(); flushL(); const prev = blocks[blocks.length - 1]; const q = mdStrip(t.replace(/^>\s?/, "")); if (prev && prev.type === "quote" && prev._open) prev.text += " " + q; else blocks.push({ type: "quote", text: q, _open: true }); continue; }
      const lm = t.match(/^([-*+]|[0-9]+[.)])\s+(.*)$/);
      if (lm) { flushP(); if (!list) list = { n: 0, t: [], toc: tocNext }; list.n++; list.t.push(mdStrip(lm[2])); continue; }
      blocks.forEach((b) => { delete b._open; });
      flushL(); para.push(line);
    }
    flushP(); flushL();
    blocks.forEach((b) => { delete b._open; });
    return { blocks, title };
  }

  function parsePlain(raw, titleHint) {
    const blocks = [];
    const IMG = /^[\[［(（【]?\s*(画像|写真|図|イメージ|image|img|photo)[^\]］)）】\n]{0,30}[\]］)）】]?$/i;
    const HEAD = /^[■□◆◇▼▲●○★☆◎【#＃]\s*\S.{0,40}$/;
    for (const b of raw.split(/\n\s*\n/)) {
      const t = b.trim(); if (!t) continue;
      const one = !t.includes("\n"), prev = blocks[blocks.length - 1];
      if (one && IMG.test(t)) { blocks.push({ type: "image", alt: "" }); continue; }
      if (one && prev && prev.type === "image" && isCaptionLike(t)) { blocks.push({ type: "caption", text: t }); continue; }
      if (/^目次\s*\n/.test(t) && t.split("\n").length >= 4) { blocks.push({ type: "toc", items: t.split("\n").length - 1, text: t }); continue; }
      if (one && HEAD.test(t) && !TERM_END.test(t)) { blocks.push({ type: "heading", level: 2, text: t.replace(/^[■□◆◇▼▲●○★☆◎【#＃]+\s*/, "").replace(/】$/, "") }); continue; }
      blocks.push({ type: "para", text: t, links: 0, bold: 0 });
    }
    return { blocks, title: titleHint || "" };
  }

  // カスタム絵文字: ⟦名前⟧ を、名前ごとに決まる私用領域の1文字(U+E000〜U+F8FF)に置き換え、1つの記号として扱う
  const CEMO = new Map();
  const cemoChar = (name) => { let h = 2166136261; for (const c of name) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } const ch = String.fromCharCode(0xe000 + ((h >>> 0) % 6400)); CEMO.set(ch, name); return ch; };
  const cemo = (t) => t.replace(/⟦([^⟦⟧\s]{1,64})⟧/g, (_, n) => cemoChar(n));
  const showEmoji = (t) => String(t).replace(/[\ue000-\uf8ff]/g, (c) => (CEMO.has(c) ? "⟦" + CEMO.get(c) + "⟧" : c));
  function parseArticle(rawIn, opts = {}) {
    const raw = cemo(rawIn.replace(/\r\n?/g, "\n"));
    let fmt = opts.format && opts.format !== "auto" ? opts.format : null;
    if (!fmt) {
      const mdSig = /^\s{0,3}#{1,6}\s+\S/m.test(raw) || /!\[[^\]]*\]\([^)]+\)/.test(raw) || (raw.match(/\*\*[^*\n]+\*\*/g) || []).length >= 2;
      const block = /<\s*(p|h[1-6]|div|figure|ul|ol|li|article|section)\b[^>]*>/i.test(raw), inl = /<\s*(img|br|a|span|b|strong|i|em|u|s|mark|font)\b[^>]*>/i.test(raw);
      fmt = block || (inl && !mdSig) ? "html" : mdSig ? "md" : "plain";
    }
    if (fmt === "html" && typeof DOMParser === "undefined") fmt = "plain";
    const p = fmt === "html" ? parseHtml(raw, opts.title) : fmt === "md" ? parseMd(raw, opts.title) : parsePlain(raw, opts.title);
    let B = p.blocks;
    // 1行ごとに<p>を使う媒体(Amebaなど)は、空の<p>を段落の区切りとして行を束ねる
    const blanks = B.filter((x) => x.type === "blank").length, np = B.filter((x) => x.type === "para").length;
    const merge = blanks >= 3 && blanks / Math.max(np, 1) >= 0.2;
    const out = []; let lp = null, broken = false;
    for (const x of B) {
      if (x.type === "blank") { broken = true; continue; }
      if (x.type === "para" && merge && lp && !broken) { lp.text += "\n" + x.text; lp.links += x.links || 0; lp.bold += x.bold || 0; lp.spans = (lp.spans || []).concat(x.spans || []); continue; }
      out.push(x); lp = x.type === "para" ? x : null; broken = false;
    }
    B = [];
    for (const x of out) {
      if (x.type !== "para") { B.push(x); continue; }
      const t = x.text.trim();
      if (/^https?:\/\/\S+$/.test(t)) { B.push({ type: "url" }); continue; }
      if (/^([#＃][^\s#＃]+\s*)+$/.test(t)) { B.push({ type: "tags", n: (t.match(/[#＃]/g) || []).length }); continue; }
      const parts = x.text.split(/\n\s*\n/).map((y) => y.trim()).filter(Boolean);
      const usedSp = new Set(), cur = {};
      parts.forEach((y, i) => {
        const sp = []; (x.spans || []).forEach((it, ix) => { if (usedSp.has(ix)) return; const p = y.indexOf(it.t, cur[it.k] || 0); if (p >= 0) { sp.push({ k: it.k, s: p, e: p + it.t.length }); usedSp.add(ix); cur[it.k] = p + it.t.length; } });
        B.push({ type: "para", text: y, links: i ? 0 : x.links || 0, bold: i ? 0 : x.bold || 0, spans: sp });
      });
    }
    for (let i = 0; i < B.length - 1; i++) if (B[i].type === "image" && B[i + 1].type === "para" && isCaptionLike(B[i + 1].text)) B[i + 1].type = "caption";
    const ps = B.filter((x) => x.type === "para"), body = ps.map((x) => x.text).join("\n\n"), esp = [], epa = []; let off = 0;
    for (const b of ps) { epa.push({ s: off, e: off + b.text.length }); for (const q of b.spans || []) esp.push({ k: q.k, s: off + q.s, e: off + q.e }); off += b.text.length + 2; }
    const emph = { plain: fmt === "plain", kinds: fmt === "html" ? [...EMKINDS] : fmt === "md" ? [...EMKINDS] : [], len: body.length, text: body, spans: esp, paras: epa };
    return { format: fmt, title: p.title, blocks: B, body, emph };
  }

  function artFeatures(art) {
    const B = art.blocks, paras = B.filter((b) => b.type === "para");
    const plen = paras.map((p) => norm(p.text).length), L = Math.max(plen.reduce((a, b) => a + b, 0), 1);
    const ksen = (t) => Math.max(cntRe(t, /[。！？!?]/g), 1), k = (n) => (n / L) * 1000, sum = (a) => a.reduce((x, y) => x + y, 0);
    let acc = 0; const pos = B.map((b) => { const q = acc / L; if (b.type === "para") acc += norm(b.text).length; return q; });
    const idx = (type) => B.map((b, i) => (b.type === type ? i : -1)).filter((i) => i >= 0);
    const hI = idx("heading"), iI = idx("image"), cI = idx("caption"), tI = idx("toc");
    const heads = hI.map((i) => B[i]), caps = cI.map((i) => B[i].text), alts = iI.map((i) => B[i].alt || "");
    const hp = (re) => (heads.length ? heads.filter((h) => re.test(h.text)).length / heads.length : 0);
    const cp = (re) => (caps.length ? caps.filter((x) => re.test(x)).length / caps.length : 0);
    const fpd = B.findIndex((b) => b.type === "para" || b.type === "image");
    const nxt = (i, type) => (B[i + 1] && B[i + 1].type === type ? 1 : 0);
    const A = {
      "本文字数(log)": Math.log(L), "段落数(log)": Math.log1p(paras.length),
      "段落字数の平均": avg(plen), "段落字数の中央値": median(plen), "段落字数の変動係数": cvar(plen),
      "1文だけの段落の率": paras.length ? paras.filter((p) => ksen(p.text) <= 1).length / paras.length : 0,
      "短い段落(40字以下)の率": plen.length ? plen.filter((n) => n <= 40).length / plen.length : 0,
      "長い段落(300字超)の率": plen.length ? plen.filter((n) => n > 300).length / plen.length : 0,
      "段落あたり文数": avg(paras.map((p) => ksen(p.text))),
      "見出し数/千字": k(heads.length), "見出し階層の種類数": new Set(heads.map((h) => h.level)).size,
      "見出し最大階層": heads.length ? Math.max(...heads.map((h) => h.level)) : 0,
      "見出し1つあたり本文字数(log)": Math.log(L / (heads.length + 1)),
      "見出しの平均字数": avg(heads.map((h) => norm(h.text).length)),
      "見出しが疑問形の率": hp(/[？?]$|でしょうか$|のか$|とは$/),
      "見出しが体言止めの率": heads.length ? heads.filter((h) => !TERM_END.test(h.text) && NOUNEND.test(h.text)).length / heads.length : 0,
      "見出しが句点で終わる率": hp(/。$/),
      "見出しに番号を含む率": hp(/^([0-9０-９]+[.．、)）]|第[0-9０-９一二三四五六七八九十]+|[①-⑩]|[Ⅰ-Ⅹ])/),
      "見出しが記号で始まる率": hp(/^[■□◆◇▼▲●○★☆【\[「]/), "見出しに【】を含む率": hp(/【/),
      "「まとめ・おわりに」系の見出し": heads.some((h) => /(まとめ|おわりに|最後に|終わりに|結論)/.test(h.text)) ? 1 : 0,
      "「はじめに・概要」系の見出し": heads.some((h) => /(はじめに|概要|はじまり|前置き|導入)/.test(h.text)) ? 1 : 0,
      "冒頭に見出しなしで導入がある": fpd >= 0 && B[fpd].type === "para" && (hI.length === 0 || hI[0] > fpd) ? 1 : 0,
      "最初の見出しの位置": heads.length ? pos[hI[0]] : 1,
      "目次あり": tI.length ? 1 : 0, "目次の位置": tI.length ? pos[tI[0]] : 1, "目次項目数": tI.length ? B[tI[0]].items || 0 : 0,
      "画像なし": iI.length ? 0 : 1, "画像数/千字": k(iI.length), "画像数(log)": Math.log1p(iI.length),
      "画像の平均間隔(log)": Math.log(L / Math.max(iI.length, 1)),
      "最初の画像の位置": iI.length ? pos[iI[0]] : 1, "最後の画像の位置": iI.length ? pos[iI[iI.length - 1]] : 1,
      "最初の要素が画像": fpd >= 0 && B[fpd].type === "image" ? 1 : 0,
      "見出し直後に画像が来る率": iI.length ? iI.filter((i) => B[i - 1] && B[i - 1].type === "heading").length / iI.length : 0,
      "画像の直後がキャプションの率": iI.length ? sum(iI.map((i) => nxt(i, "caption"))) / iI.length : 0,
      "連続する画像の率": iI.length ? sum(iI.map((i) => nxt(i, "image"))) / iI.length : 0,
      "記事末尾が画像": B.length && B[B.length - 1].type === "image" ? 1 : 0,
      "引用ブロック/千字": k(idx("quote").length), "リスト数/千字": k(idx("list").length),
      "リスト項目数/千字": k(sum(idx("list").map((i) => B[i].items || 0))), "区切り線/千字": k(idx("hr").length),
      "リンク数/千字": k(sum(paras.map((p) => p.links || 0))),
      "見出し画像あり": idx("hero").length ? 1 : 0, "埋め込み/千字": k(idx("embed").length), "URL単独行/千字": k(idx("url").length),
      "ハッシュタグあり": idx("tags").length ? 1 : 0, "ハッシュタグ数(log)": Math.log1p(sum(idx("tags").map((i) => B[i].n || 0))),
      "引用に出典がある率": idx("quote").length ? sum(idx("quote").map((i) => B[i].source || 0)) / idx("quote").length : 0,
    };
    const t = art.title || "", tl = norm(t).length, tm = (re) => (re.test(t) ? 1 : 0);
    const tr = (re) => (tl ? cntRe(norm(t), re) / tl : 0);
    const T = {
      "タイトルあり": t ? 1 : 0, "タイトル字数": tl,
      "タイトルに句点": tm(/。/), "タイトルに読点": tm(/、/), "タイトルが疑問形": tm(/[？?]$|でしょうか$|のか$|とは$/),
      "タイトルが体言止め": t && !TERM_END.test(t) && NOUNEND.test(t) ? 1 : 0,
      "タイトルに！": tm(/[！!]/), "タイトルに？": tm(/[？?]/), "タイトルに【】": tm(/【/), "タイトルに「」": tm(/「/),
      "タイトルに数字": tm(/[0-9０-９]/), "タイトルに半角英数": tm(/[A-Za-z0-9]/),
      "タイトルに区切り記号(｜：-)": tm(/[｜|：:]| [-–—―] /), "タイトルにスペース": tm(/[ 　]/), "タイトルに波線": tm(/[〜~～]/),
      "タイトルのひらがな率": tr(/[ぁ-ゟ]/g), "タイトルの漢字率": tr(/[一-鿿々]/g), "タイトルのカタカナ率": tr(/[゠-ヿ]/g),
      "タイトルに「とは」": tm(/とは/), "タイトルに「について」": tm(/について/), "タイトルに「方法・やり方」": tm(/(方法|やり方)/),
      "タイトルに「理由・原因」": tm(/(理由|原因)/), "タイトルに「してみた」": tm(/してみ/), "タイトルに「まとめ・解説」": tm(/(まとめ|解説)/),
      "キャプションなし": caps.length ? 0 : 1, "キャプション数/画像数": iI.length ? caps.length / iI.length : 0,
      "キャプション平均字数": avg(caps.map((x) => norm(x).length)), "キャプション句点終止率": cp(/。$/),
      "キャプション体言止め率": caps.length ? caps.filter((x) => !TERM_END.test(x) && NOUNEND.test(x)).length / caps.length : 0,
      "キャプションが記号始まり率": cp(/^[▲▼△▽↑↓※＊*◆◇■□]/), "キャプションに出典語": cp(/(出典|引用|撮影|写真|画像|図)/),
      "キャプションが括弧始まり": cp(/^[（(]/),
      "alt平均字数": avg(alts.map((a) => norm(a).length)), "altありの率": iI.length ? alts.filter((a) => a).length / iI.length : 0,
    };
    return { "記事の構造": A, "タイトル・キャプション": T };
  }

  // items -> {fam: matrix, overall: matrix(各観点を自身の中央値で割って平均)}

  // 文章どうしの流用(同じ文面)の検出と除去。shingle=連続N字の一致。
  function overlap(items, N = 15, thr = 0.5) {
    const SEN = /[^。！？!?\n]+[。！？!?]*/g;
    const prep = items.map((x) => x.text.replace(/\s+/g, ""));
    const sh = (t) => { const S = new Set(); for (let i = 0; i + N <= t.length; i++) S.add(t.slice(i, i + N)); return S; };
    const sets = prep.map(sh);
    const cov = (t, S) => { if (t.length < N) return 0; let h = 0, n = 0; for (let i = 0; i + N <= t.length; i++) { n++; if (S.has(t.slice(i, i + N))) h++; } return n ? h / n : 0; };
    const m = items.map((_, i) => items.map((_, j) => (i === j ? 0 : cov(prep[i], sets[j]))));
    const cleaned = items.map((x, i) => {
      const others = new Set(); sets.forEach((S, j) => { if (j !== i) for (const v of S) others.add(v); });
      let removed = 0, total = 0;
      const text = x.text.replace(SEN, (sen) => {
        const t = sen.replace(/\s+/g, ""); if (t.length < N) return sen;
        total += t.length;
        if (cov(t, others) >= thr) { removed += t.length; return ""; }
        return sen;
      }).replace(/\n{3,}/g, "\n\n");
      return { ...x, text, removedRate: total ? removed / total : 0 };
    });
    return { matrix: m, cleaned };
  }

  // 既知の本人記事(K)と模倣記事(M)から、どの観点が模倣に耐えて本人を分けるかを測り、A群を位置づける
  function reference(A, K, M) {
    const items = [...A, ...K, ...M], a = A.length, k = K.length, m = M.length;
    const { fam, overall } = allDist(items);
    const rows = [];
    const mats = { "総合": overall, ...fam };
    for (const f in mats) {
      const D = mats[f], kk = [], km = [];
      for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) kk.push(D[a + i][a + j]);
      for (let i = 0; i < k; i++) for (let j = 0; j < m; j++) km.push(D[a + i][a + k + j]);
      let w = 0; for (const x of kk) for (const y of km) w += x < y ? 1 : x === y ? 0.5 : 0;
      const auc = w / (kk.length * km.length), mean = (v) => v.reduce((p, q) => p + q, 0) / v.length;
      const mKK = mean(kk), mKM = mean(km);
      const pos = A.map((_, i) => { let d = 0; for (let j = 0; j < k; j++) d += D[i][a + j]; d /= k; return mKM - mKK > 1e-9 ? (d - mKK) / (mKM - mKK) : null; });
      rows.push({ fam: f, auc, mKK, mKM, pos });
    }
    return { rows, names: A.map((x) => x.name) };
  }

  // ワードクラウド用: 記事の自立語(名詞・固有名詞・動詞・形容詞・副詞)の出現数
  const WSTOP = new Set(["こと", "もの", "ため", "よう", "これ", "それ", "あれ", "ところ", "わけ", "はず", "場合", "感じ", "自分", "今回", "今日", "最近", "以前", "一つ", "ひと", "方", "人", "する", "いる", "ある", "なる", "できる", "いう", "くる", "れる", "ない", "思う", "ほど", "とても", "もう", "まだ", "また", "よく", "やはり", "すでに", "ちょっと", "もっと"]);
  // 共起: 同じ文に出た自立語の組の数(1記事内で2回以上出た組だけ。組は[語A, 語B, 回数]。語は「品詞\u0001語」)
  function cooc(text) {
    if (!TK) return null;
    const F = features(text);
    if (F.__co !== undefined) return F.__co;
    const m = new Map();
    for (const ws of F.__sent || []) {
      const v = ws.filter((x) => !WSTOP.has(x.split("\u0001")[1])).sort();
      for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) { const k = v[i] + "\u0002" + v[j]; m.set(k, (m.get(k) || 0) + 1); }
    }
    const co = [...m].filter(([, n]) => n >= 2).map(([k, n]) => { const [a, b] = k.split("\u0002"); return [a, b, n]; });
    Object.defineProperty(F, "__co", { value: co, enumerable: false, writable: true });
    return co;
  }
  function words(text) {
    if (!TK) return null;
    const F = features(text), m = new Map();
    for (const { w, k } of F.__lex || []) { if (WSTOP.has(w)) continue; const key = k + "\u0001" + w; m.set(key, (m.get(key) || 0) + 1); }
    return [...m].map(([key, n]) => { const [k, w] = key.split("\u0001"); return { w, k, n }; });
  }
  const lenOf = (x) => (x.fz ? x.fz.len : norm(x.text).length);
  const wholeEm = (x) => (x.fz ? x.fz.units[0].em : sliceEmph(x.art, 0, x.text.length));
  const halfCut = (body) => {
    if (norm(body).length < 1600) return -1;
    const sents = body.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [body]; let acc = 0, cut = 0;
    for (let k = 0; k < sents.length; k++) { acc += sents[k].length; if (acc >= body.length / 2) { cut = acc; break; } }
    return cut;
  };
  // 保存用: 記事の本文を持たずに、計算に必要な値だけを取り出す(全体・前半・後半の3単位)
  function freeze(art, name) {
    if (!TK) throw new Error("辞書の読み込み後に保存できます");
    const body = art.body, tb = [], ix = new Map(), id = (v) => { if (!ix.has(v)) { ix.set(v, tb.length); tb.push(v); } return ix.get(v); };
    const slim = (em) => (em ? { plain: em.plain, kinds: em.kinds, len: em.len, spans: em.spans, paras: em.paras, kp: em.kp } : null);
    const pack = (text, em) => {
      const F = features(text), fam = {}, lex = new Map();
      for (const k of Object.keys(F)) fam[k] = F[k];
      for (const { w, k } of F.__lex) { const key = k + "\u0001" + w; lex.set(key, (lex.get(key) || 0) + 1); }
      const G = grams(text), g = []; for (const [k, v] of G.c) g.push(k, v);
      return { fam, lex: [...lex].map(([k, v]) => [id(k), v]), pos: F.__tok.pos.map(id), func: F.__tok.func.map(id), roles: F.__roles.map(id), col: F.__col.map(id), g, gtot: G.tot, em: slim(em) };
    };
    const cut = halfCut(body), units = [pack(body, sliceEmph(art, 0, body.length))];
    if (cut >= 0) units.push(pack(body.slice(0, cut), sliceEmph(art, 0, cut)), pack(body.slice(cut), sliceEmph(art, cut, body.length)));
    const co0 = cooc(body).map(([a, b, n]) => [id(a), id(b), n]);
    return { name, title: art.title || "", co: co0, fmt: art.format, len: norm(body).length, head: norm(body).slice(0, 10), af: artFeatures(art), table: tb, units };
  }
  let FZN = 0;
  // 名前を変えた観点(古い名前で保存したファイルを、新しい名前で読む。値と計算は同じ)
  const RENAMED = { "論の構造": "論述の表現" };
  function thaw(rec, name) {
    if (!TK) throw new Error("辞書の読み込み後に使えます");
    const tb = rec.table, uid = ++FZN, keys = ["w", "a", "b"].slice(0, rec.units.length).map((k) => "\u0001FZ" + uid + k);
    const units = rec.units.map((u, i) => {
      const F = {}; for (const k of Object.keys(u.fam)) F[RENAMED[k] || k] = u.fam[k];
      const lex = []; for (const [i2, n] of u.lex) { const [k, w] = tb[i2].split("\u0001"); for (let j = 0; j < n; j++) lex.push({ w, k }); }
      Object.defineProperty(F, "__lex", { value: lex, enumerable: false });
      Object.defineProperty(F, "__tok", { value: { pos: u.pos.map((j) => tb[j]), func: u.func.map((j) => tb[j]) }, enumerable: false });
      Object.defineProperty(F, "__roles", { value: u.roles.map((j) => tb[j]), enumerable: false });
      Object.defineProperty(F, "__col", { value: u.col.map((j) => tb[j]), enumerable: false });
      if (i === 0) Object.defineProperty(F, "__co", { value: rec.co ? rec.co.map(([a, b, n]) => [tb[a], tb[b], n]) : null, enumerable: false, writable: true });
      FZF.set(keys[i], F);
      const c = new Map(); for (let j = 0; j < u.g.length; j += 2) c.set(u.g[j], u.g[j + 1]);
      FZG.set(keys[i], { c, tot: u.gtot });
      return { key: keys[i], em: u.em };
    });
    return { name: name || rec.name, title: rec.title || "", text: keys[0], len: rec.len, head: rec.head, af: rec.af, art: { format: rec.fmt, emph: units[0].em }, fz: { len: rec.len, units } };
  }

  // かんたんモード: AとBを比べて総合評価を出す。各群は「同じ書き手の文章」としてまとめて入れる前提。
  function simple(A, B) {
    const SPL = 1600, units = [];
    const split = (x, g, t) => {
      if (x.fz) { const u = x.fz.units; for (const k of u.length === 1 ? [0] : [1, 2]) units.push({ g, t, text: u[k].key, emph: u[k].em }); return; }
      const body = x.text, L = norm(body).length;
      if (L < SPL) { units.push({ g, t, text: body, art: x.art, emph: sliceEmph(x.art, 0, body.length) }); return; }
      const sents = body.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [body];
      let acc = 0, cut = 0; const half = body.length / 2;
      for (let i = 0; i < sents.length; i++) { acc += sents[i].length; if (acc >= half) { cut = acc; break; } }
      units.push({ g, t, text: body.slice(0, cut), art: x.art, emph: sliceEmph(x.art, 0, cut) }, { g, t, text: body.slice(cut), art: x.art, emph: sliceEmph(x.art, cut, body.length) });
    };
    A.forEach((x, i) => split(x, 0, "a" + i)); B.forEach((x, i) => split(x, 1, "b" + i));
    const items = units.map((u) => ({ name: u.t, text: u.text, emph: u.emph }));
    const { fam, overall: overall0, active, feats } = allDist(items);
    const nU = units.length, halfPairs = []; for (let i = 0; i < nU; i++) for (let j = i + 1; j < nU; j++) if (units[i].t === units[j].t) halfPairs.push([i, j]);
    const { W: FWT, rel: REL } = famWeights(fam, active, halfPairs), overall = active.length ? combineFam(fam, active, FWT) : overall0;
    const mats = { "総合": overall, ...fam };
    const n = units.length, texts = [...new Set(units.map((u) => u.t))], gOf = (t) => (t[0] === "a" ? 0 : 1);
    const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    const parts = (D, lab) => {
      const cr = [], wd = [], wh = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const gi = lab[units[i].t], gj = lab[units[j].t];
        if (gi !== gj) cr.push(D[i][j]); else if (units[i].t !== units[j].t) wd.push(D[i][j]); else wh.push(D[i][j]);
      }
      return { cross: mean(cr), wd: mean(wd), wh: mean(wh), hasWd: wd.length > 0 };
    };
    const lab0 = {}; texts.forEach((t) => (lab0[t] = gOf(t)));
    const stat = (D, lab) => { const p = parts(D, lab); const w = p.wd != null ? p.wd : p.wh; return w ? p.cross / w : null; };
    const D0g = mats["総合"];

    // 各群の内側のそろい方(別人が混ざっていないかの確認)
    const gstat = (() => {
      const out = { g: [null, null], texts: [] };
      for (const g of [0, 1]) {
        const idx = units.map((u, i) => (u.g === g ? i : -1)).filter((i) => i >= 0), v = [];
        for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) if (units[idx[a]].t !== units[idx[b]].t) v.push(D0g[idx[a]][idx[b]]);
        out.g[g] = v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
      }
      for (const t of texts) {
        const g = gOf(t), mine = units.map((u, i) => (u.t === t ? i : -1)).filter((i) => i >= 0), others = units.map((u, i) => (u.g === g && u.t !== t ? i : -1)).filter((i) => i >= 0);
        if (!others.length) { out.texts.push({ t, g, d: null }); continue; }
        let sum = 0, c = 0; for (const i of mine) for (const j of others) { sum += D0g[i][j]; c++; }
        out.texts.push({ t, g, d: sum / c });
      }
      return out;
    })();
    const rows = [];
    for (const f in mats) {
      const p = parts(mats[f], lab0), w = p.wd != null ? p.wd : p.wh;
      rows.push({ fam: f, cross: p.cross, within: w, R: w ? p.cross / w : null, weight: f === "総合" ? null : FWT[f], rel: f === "総合" ? null : REL[f] });
    }

    // 群としての傾向の近さ: 特徴量ごとの群平均の差を、群内のばらつきで割った値(標準化した平均差)
    const trend = (() => {
      const gA = units.map((u, i) => (u.g === 0 ? i : -1)).filter((i) => i >= 0), gB = units.map((u, i) => (u.g === 1 ? i : -1)).filter((i) => i >= 0);
      const mn = (v) => v.reduce((a, b) => a + b, 0) / v.length, vr = (v) => { const m = mn(v); return v.length > 1 ? v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1) : 0; };
      const rowsT = [], famM = [];
      for (const f of active) {
        if (!feats[0][f] || typeof feats[0][f] !== "object") continue;
        const ds = [];
        for (const nm of Object.keys(feats[0][f])) {
          if (EXCLI.has(f + "|" + nm)) continue;
          const val = (i) => { const x = feats[i][f][nm]; return nm.includes("/千字") ? Math.log1p(x) : x; };
          const a = gA.map(val), b = gB.map(val);
          if (a.some((x) => !isFinite(x)) || b.some((x) => !isFinite(x))) continue;
          const all = [...a, ...b], sdAll = Math.sqrt(vr(all));
          if (sdAll < 1e-9) continue;
          let sw = (vr(a) * (a.length - 1) + vr(b) * (b.length - 1)) / Math.max(a.length + b.length - 2, 1);
          const sd = Math.max(Math.sqrt(sw), 0.25 * sdAll);
          const d = Math.max(-4, Math.min(4, (mn(a) - mn(b)) / sd));
          ds.push(Math.abs(d)); rowsT.push({ fam: f, name: nm, mA: mn(a), mB: mn(b), d });
        }
        if (ds.length) famM.push({ fam: f, m: mn(ds) });
      }
      if (!famM.length) return null;
      const wsum = famM.reduce((a, x) => a + (FWT[x.fam] || 1), 0), obs = famM.reduce((a, x) => a + (FWT[x.fam] || 1) * x.m, 0) / wsum;
      const nAe = Math.max(2, A.length), nBe = Math.max(2, B.length), E0 = 0.798 * Math.sqrt(1 / nAe + 1 / nBe) * 1.15;
      rowsT.sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      return { obs, E0, score: Math.min(100, (100 * E0) / Math.max(obs, 1e-9)), fams: famM.map((x) => ({ ...x, score: Math.min(100, (100 * E0) / Math.max(x.m, 1e-9)) })).sort((x, y) => x.score - y.score), top: rowsT.slice(0, 12), all: rowsT };
    })();
    // 置換検定(文章単位で群を入れ替える)
    const nA = A.length, nB = B.length, nt = nA + nB;
    let p = null, combos = 0, nullQ = null; const nulls = [];
    const tot = (() => { let c = 1; for (let i = 1; i <= nA; i++) c = (c * (nt - nA + i)) / i; return Math.round(c); })();
    const D0 = mats["総合"], obs = stat(D0, lab0);
    if (obs != null && tot >= 20 && A.length + B.length >= 5 && A.length + B.length >= 5) {
      const rnd = rngOf(7); let ge = 0, m = 0;
      const tryLab = (set) => { const lab = {}; texts.forEach((t, i) => (lab[t] = set.has(i) ? 0 : 1)); const v = stat(D0, lab); if (v != null) { const arr = [...set], isTrue = arr.every((i) => i < nA), isMirror = nA === nB && arr.every((i) => i >= nA); m++; if (!isTrue && !isMirror) nulls.push(v); if (v >= obs - 1e-12) ge++; } };
      if (tot <= 3000) { const idx = (k, st, cur) => { if (cur.length === k) { tryLab(new Set(cur)); return; } for (let i = st; i < nt; i++) { cur.push(i); idx(k, i + 1, cur); cur.pop(); } }; idx(nA, 0, []); }
      else for (let r = 0; r < 3000; r++) { const a = texts.map((_, i) => i); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } tryLab(new Set(a.slice(0, nA))); }
      p = m ? ge / m : null; combos = m; nulls.sort((a, b) => a - b); const qq = (f) => nulls[Math.min(nulls.length - 1, Math.floor(f * nulls.length))]; nullQ = nulls.length ? { q05: qq(0.05), q50: qq(0.5), q95: qq(0.95), n: nulls.length } : null;
    }
    const basis = rows[0].within != null && parts(D0, lab0).wd != null ? "別の文章どうし" : "同じ文章の前半と後半";
    const P0 = parts(D0, lab0), hh = P0.wh, absn = { h: hh, cross: P0.cross, wd: P0.wd }; return { rows, trend, absn, gstat, p, combos, nullQ, basis, nUnits: n, nA, nB, active, lens: [...A, ...B].map(lenOf) };
  }

  // 複数の文章をまとめて比べる(総当たりの距離・基準・組ごとの観点別の差)
  function many(texts) {
    const SPL = 1600, items = texts.map((x) => ({ name: x.name, text: x.text, emph: wholeEm(x) })), n = texts.length, pairs = [];
    texts.forEach((x, i) => {
      if (x.fz) { if (x.fz.units.length === 3) { pairs.push([items.length, items.length + 1]); items.push({ name: x.name + "前", text: x.fz.units[1].key, emph: x.fz.units[1].em }, { name: x.name + "後", text: x.fz.units[2].key, emph: x.fz.units[2].em }); } return; }
      const body = x.text; if (norm(body).length < SPL) return;
      const sents = body.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [body];
      let acc = 0, cut = 0; for (let k = 0; k < sents.length; k++) { acc += sents[k].length; if (acc >= body.length / 2) { cut = acc; break; } }
      pairs.push([items.length, items.length + 1]); items.push({ name: x.name + "前", text: body.slice(0, cut), emph: sliceEmph(x.art, 0, cut) }, { name: x.name + "後", text: body.slice(cut), emph: sliceEmph(x.art, cut, body.length) });
    });
    const { fam, overall: ov0, active: actM } = allDist(items);
    const { W: FWm } = famWeights(fam, actM, pairs), overall = actM.length ? combineFam(fam, actM, FWm) : ov0;
    const sub = (D) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => D[i][j]));
    const base = (D) => (pairs.length ? pairs.reduce((a, [p, q]) => a + D[p][q], 0) / pairs.length : null);
    const famD = {}, famBase = {};
    for (const f in fam) { famD[f] = sub(fam[f]); famBase[f] = base(fam[f]); }
    return { names: texts.map((x) => x.name), D: sub(overall), base: base(overall), famD, famBase, nBase: pairs.length, lens: texts.map(lenOf) };
  }


  // 基準の群と比べる: 基準の群の内側の距離(同じ書き手の水準)を物差しにして、各群の記事がその範囲に入るかを見る
  function against(ref, groups) {
    const SPL = 1600, whole = [...ref, ...groups.flatMap((g) => g.items)], n = whole.length, pairs = [];
    const items = whole.map((x) => ({ name: x.name, text: x.text, emph: wholeEm(x) }));
    whole.forEach((x) => {
      if (x.fz) { if (x.fz.units.length === 3) { pairs.push([items.length, items.length + 1]); items.push({ name: x.name + "前", text: x.fz.units[1].key, emph: x.fz.units[1].em }, { name: x.name + "後", text: x.fz.units[2].key, emph: x.fz.units[2].em }); } return; }
      const body = x.text; if (norm(body).length < SPL) return;
      const sents = body.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [body];
      let acc = 0, cut = 0; for (let k = 0; k < sents.length; k++) { acc += sents[k].length; if (acc >= body.length / 2) { cut = acc; break; } }
      pairs.push([items.length, items.length + 1]); items.push({ name: x.name + "前", text: body.slice(0, cut), emph: sliceEmph(x.art, 0, cut) }, { name: x.name + "後", text: body.slice(cut), emph: sliceEmph(x.art, cut, body.length) });
    });
    const { fam, overall: ov0, active } = allDist(items);
    const { W } = famWeights(fam, active, pairs), overall = active.length ? combineFam(fam, active, W) : ov0;
    const nr = ref.length, mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const loo = (D) => ref.map((_, i) => mean(ref.map((_, k) => k).filter((k) => k !== i).map((k) => D[i][k])));
    const refLoo = loo(overall);
    const upper = (m) => (refLoo.filter((x) => x > m + 1e-12).length + 0.5 * refLoo.filter((x) => Math.abs(x - m) <= 1e-12).length) / refLoo.length;
    const scoreOf = (m) => Math.min(100, 200 * upper(m));
    const famLoo = {}; for (const f of active) famLoo[f] = mean(loo(fam[f]));
    let off = nr; const out = [];
    for (const g of groups) {
      const idx = g.items.map((_, j) => off + j); off += g.items.length;
      const arts = idx.map((t) => { const m = mean(ref.map((_, r) => overall[t][r])); return { name: items[t].name, dist: m, ratio: m / mean(refLoo), score: scoreOf(m) }; });
      const wd = []; for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) wd.push(overall[idx[a]][idx[b]]);
      const fr = active.map((f) => { const c = mean(idx.flatMap((t) => ref.map((_, r) => fam[f][t][r]))); return { fam: f, ratio: famLoo[f] ? c / famLoo[f] : null }; }).filter((x) => x.ratio != null && isFinite(x.ratio)).sort((a, b) => b.ratio - a.ratio);
      out.push({ name: g.name, arts, score: mean(arts.map((x) => x.score)), within: mean(wd), fams: fr });
    }
    return { nRef: nr, refNames: ref.map((x) => x.name), refLoo, refMean: mean(refLoo), groups: out, active, nUnits: items.length, D: overall.slice(0, n).map((row) => row.slice(0, n)), names: whole.map((x) => x.name) };
  }

  // 共通話題の類似度: AとBが同じ名詞をどれだけ共有するか(0〜1)
  function topicSim(A, B, withShared) {
    const GEN = new Set(["こと", "もの", "ため", "よう", "これ", "それ", "あれ", "ところ", "わけ", "はず", "場合", "感じ", "自分", "今回", "今日", "最近", "以前", "一つ", "ひと", "方", "人", "of"]);
    const vec = (arr) => {
      const m = new Map();
      for (const x of arr) {
        const f = features(x.text);
        if (TK && f.__lex) { for (const { w, k } of f.__lex) if (k === "名詞" && w.length > 1 && !GEN.has(w)) m.set(w, (m.get(w) || 0) + 1); }
        else { for (const r of x.text.match(/[一-鿿々゠-ヿ]{2,}/g) || []) for (let i = 0; i + 2 <= r.length; i++) { const g = r.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } }
      }
      for (const [k, v] of m) m.set(k, Math.sqrt(v));
      return m;
    };
    const a = vec(A), b = vec(B); let dot = 0, na = 0, nb = 0;
    for (const [k, v] of a) { na += v * v; if (b.has(k)) dot += v * b.get(k); }
    for (const v of b.values()) nb += v * v;
    const sim = na && nb ? dot / Math.sqrt(na * nb) : 0;
    if (!withShared) return sim;
    const sh = []; for (const [k, v] of a) if (b.has(k)) sh.push({ w: k, a: v * v, b: b.get(k) ** 2, c: (v * b.get(k)) / Math.sqrt(Math.max(na * nb, 1e-12)) });
    return { sim, shared: sh.sort((x, y) => y.c - x.c).slice(0, 20) };
  }

  // 観点の重み: 系統ごとに均等(似た観点の重複を抑える) × 信頼度(同じ文章の前後半がどれだけノイズか)
  const SYS = { "表記": ["句読点", "改行・レイアウト", "表記ゆれ", "文字種・記号", "字面・文字種の並び"], "装飾": [EMPHF], "文": ["文の書き方", "敬体の使い分け", "文長リズム", "文頭・接続・副詞", "誤用・口語・定型", "論述の表現", "論述の順序", "人称・言い切り"], "語彙": ["品詞の構成", "品詞の並び", "機能語の並び", "語彙の豊富さ", "読点と文節", "拍のリズム"], "助詞語尾": ["助詞・語尾"] };
  function sysWeights(active) {
    const W = {}, sysOf = (f) => Object.keys(SYS).find((k) => SYS[k].includes(f));
    for (const f of active) { const sk = sysOf(f), n = sk ? active.filter((g) => SYS[sk].includes(g)).length : 1; W[f] = 1 / n; }
    return W;
  }
  function famWeights(fam, active, halfPairs) {
    const W = sysWeights(active), rel = {};
    for (const f of active) {
      let r = 1;
      if (halfPairs.length) {
        const D = fam[f], m = D.length, off = []; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) off.push(D[i][j]);
        const md = median(off) || 1, h = halfPairs.reduce((a, [p, q]) => a + D[p][q], 0) / halfPairs.length;
        r = Math.max(0.2, Math.min(1, 1 - h / md));
      }
      rel[f] = r; W[f] = W[f] * r;
    }
    return { W, rel };
  }
  function combineFam(fam, active, W) {
    const m = fam[active[0]].length, overall = Array.from({ length: m }, () => new Array(m).fill(0));
    const ws = active.reduce((a, f) => a + (W[f] || 1), 0);
    for (const f of active) {
      const off = []; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) off.push(fam[f][i][j]);
      const md = median(off) || 1, w = W[f] || 1;
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) overall[i][j] += (w * fam[f][i][j]) / md / ws;
    }
    return overall;
  }
  let EXCL = new Set(), EXCLI = new Set(), RELMAP = null;
  // 段落の区切り方と字下げで値が変わる項目。HTML・Markdown・テキストが混ざるときは除いて計算する
  // (同じ本文をテキスト・HTML・Markdownにして、48作品のうち2作品以上で値が変わった項目)
  const PARA = ["改行・レイアウト|段落数/千字", "改行・レイアウト|段落平均字数", "改行・レイアウト|改行数/千字", "改行・レイアウト|空行率", "改行・レイアウト|行頭全角スペース率", "文字種・記号|全角スペース/千字", "文長リズム|段落冒頭文の長さ/平均文長", "論述の表現|段落内の文数(平均)", "論述の表現|段落冒頭が主張的な率", "論述の表現|段落末が主張的な率", "論述の表現|段落冒頭が疑問の率", "論述の表現|段落冒頭が逆接の率", "論述の表現|段落冒頭が結論標識の率", "論述の表現|段落冒頭が例示の率", "論述の表現|冒頭段落が主張的(頭括)", "論述の表現|最終段落が主張的(尾括)", "記事の構造|段落数(log)", "記事の構造|段落字数の平均", "記事の構造|段落字数の中央値", "記事の構造|段落字数の変動係数", "記事の構造|段落あたり文数", "記事の構造|長い段落(300字超)の率", "記事の構造|1文だけの段落の率", "記事の構造|短い段落(40字以下)の率"];
  function allDist(items) {
    const feats = items.map((x) => features(x.text));
    const hasM = !!TK && feats.every((f) => f.__tok);
    const hasA = items.every((x) => x.art || x.af);
    const afeats = hasA ? items.map((x) => x.af || artFeatures(x.art)) : [];
    const ems = items.map(emOf), ekinds = ems.every((e) => e && !e.plain) ? EMKINDS.filter((kd) => ems.every((e) => e.kinds.includes(kd))) : [];
    const hasE = ekinds.length > 0 && ems.some((e) => e.spans.some((x) => ekinds.includes(x.k)));
    const efeats = hasE ? ems.map((e) => ({ [EMPHF]: emphFeatures(e, ekinds) })) : [];
    const active = [...BASE, ...(hasM ? MORPH : []), ...(hasA ? ARTF : []), ...(hasE ? [EMPHF] : [])].filter((f) => !EXCL.has(f));
    const fam = {}, Zs = {};
    for (const f of active) {
      if (f === "助詞・語尾") fam[f] = ngramDist(items);
      else if (f === "論述の順序") fam[f] = seqDist(feats.map((x) => x.__roles), [1, 2, 3], 120);
      else if (f === "品詞の並び") fam[f] = seqDist(feats.map((x) => x.__tok.pos), [1, 2, 3], 250);
      else if (f === "機能語の並び") fam[f] = seqDist(feats.map((x) => x.__tok.func), [1, 2], 200);
      else if (f === "評価語の結びつき") {
        const a = numFamilyDist(feats, f), b = seqDist(feats.map((x) => x.__col), [1], 150), m = a.length;
        const md = (D) => { const o = []; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) o.push(D[i][j]); return median(o) || 1; };
        const ma = md(a), mb = md(b); fam[f] = a.map((row, i) => row.map((v, j) => (v / ma + b[i][j] / mb) / 2 * ma));
      }
      else if (f === EMPHF) fam[f] = numFamilyDist(efeats, f);
      else if (ARTF.includes(f)) fam[f] = numFamilyDist(afeats, f);
      else fam[f] = numFamilyDist(feats, f);
      Zs[f] = LASTZ;
    }
    const Wb = sysWeights(active); for (const f of active) if (RELMAP && RELMAP[f] != null) Wb[f] *= RELMAP[f];
    const overall = active.length ? combineFam(fam, active, Wb) : Array.from({ length: items.length }, () => new Array(items.length).fill(0));
    return { fam, overall, feats, active, Zs, afeats, efeats };
  }

  // ---- 特徴: 現代文コーパス(ABEJA CC-JA)の基準値の上での位置 ----
  // 文章の各項目を、同じくらいの字数の現代文の中での位置(0〜1)に直す。観点ごとに、典型からの離れ具合を現代文の中での順位(0〜100)で表す。
  // 基準値に使わない観点と項目: 改行・段落・URL・装飾は ABEJA の処理で元の形を保っていないため。内容の観点は文体ではないため。
  const MSEQ = { "助詞・語尾": null, "論述の順序": [[1, 2, 3], 120], "品詞の並び": [[1, 2, 3], 250], "機能語の並び": [[1, 2], 200] };
  const MSKIP = new Set(["改行・レイアウト", "立場・評価の語", "呼称・敬称", "評価語の結びつき"]);
  const MSKIPI = new Set(["文字種・記号|URL/千字"]);
  const MLENS = [600, 1200, 3000, 6000];
  function seqVec(F, text, fam) {
    const m = new Map();
    if (fam === "助詞・語尾") { const G = grams(text); for (const [g, v] of G.c) m.set(g, v / G.tot); return m; }
    const s = fam === "論述の順序" ? F.__roles : fam === "品詞の並び" ? F.__tok.pos : F.__tok.func, orders = MSEQ[fam][0];
    for (const n of orders) { const tot = Math.max(s.length - n + 1, 1); for (let i = 0; i + n <= s.length; i++) { const g = n + "\u0001" + s.slice(i, i + n).join("|"); m.set(g, (m.get(g) || 0) + 1 / tot); } }
    return m;
  }
  // 基準値を作る・当てはめるための値(数値の項目と、並びの観点の出現率)
  function profileOf(text) {
    const F = features(text), num = {}, seq = {};
    for (const f of [...BASE, ...MORPH]) {
      if (MSKIP.has(f)) continue;
      if (f in MSEQ) { if (f === "助詞・語尾" || (F.__tok && F.__roles)) seq[f] = seqVec(F, text, f); continue; }
      if (!F[f] || typeof F[f] !== "object") continue;
      const o = {}; for (const n of Object.keys(F[f])) { const k = f + "|" + n; if (PARA.includes(k) || MSKIPI.has(k)) continue; const v = F[f][n]; if (isFinite(v)) o[n] = n.includes("/千字") ? Math.log1p(v) : v; }
      num[f] = o;
    }
    return { num, seq };
  }
  // 分位点(0, 5, …, 100%)から、値の位置(0〜1)を求める。同じ値が続くところは、その範囲の中央
  function pctOf(q, x) {
    const k = q.length - 1; let a = 0, b = 0; x = +(+x).toPrecision(5);  // 基準値は5桁で記録しているので、5桁で比べる
    for (const v of q) { if (v < x - 1e-12) a++; if (v <= x + 1e-12) b++; }
    if (b > a) return ((Math.max(a - 1, 0) + (b - 1)) / 2) / k;
    if (a === 0) return 0; if (a > k) return 1;
    const lo = q[a - 1], hi = q[a]; return (a - 1 + (hi > lo ? (x - lo) / (hi - lo) : 0.5)) / k;
  }
  const NZ = (p) => { const e = Math.min(Math.max(p, 0.005), 0.995), t = Math.sqrt(-2 * Math.log(e < 0.5 ? e : 1 - e)), z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t); return e < 0.5 ? -z : z; };
  const nearLen = (n) => MLENS.reduce((b, L) => (Math.abs(Math.log(n / L)) < Math.abs(Math.log(n / b)) ? L : b), MLENS[0]);
  // 観点ごとの離れ具合(数値の観点: 項目の位置を正規分布の値に直した2乗の平均、並びの観点: 出現率の差の絶対値の平均)
  function famDev(P, B, f, G) {
    if (B.seq[f]) { const S = B.seq[f], v = P.seq[f], g = G[f]; if (!v) return null; let t = 0; g.forEach((w, i) => { t += Math.abs(((v.get(w) || 0) - S.m[i]) / S.s[i]); }); return { d: t / g.length }; }
    const Q = B.num[f], o = P.num[f]; if (!Q || !o) return null;
    let t = 0, c = 0; const items = [];
    for (const n of Object.keys(Q)) { if (o[n] == null) continue; const p = pctOf(Q[n], o[n]), z = NZ(p); t += z * z; c++; items.push({ name: n, p }); }
    return c ? { d: t / c, items } : null;
  }
  // 文章1本の特徴: {観点: {r: 現代文の中での順位(0〜100), items: [{name, p}]}}
  function rarity(text, len) {
    const BV = root.MODERN; if (!BV) return null;
    const L = nearLen(len || norm(text).length), B = BV.len[L], P = profileOf(text), out = {};
    for (const f of BV.fams) { const r = famDev(P, B, f, BV.g); if (!r) continue; out[f] = { r: 100 * pctOf(B.dev[f], r.d), items: r.items || null }; }
    return { L, fams: out };
  }

  // ---- 同一筆者の確率(青空文庫で当てはめたロジスティック回帰。docs/calibration.md) ----
  // 入力: 総合点、基準と群の本数、文章の平均字数(300〜6000字に収める)。出力: 同じ書き手である確率(同じ書き手かどうかを五分五分とみなした場合)
  function lrX(abs, nr, ng, LR, LG) {
    // 字数と本数は、校正で測った範囲(300〜3000字、基準2〜6本、群1〜3本)に収めて使う
    const c = (L) => Math.log(Math.min(3000, Math.max(300, L)) / 1500), a = (abs - 75) / 10, lr = c(LR), lg = c(LG), r = Math.log(Math.min(6, nr) / 4), g = Math.log(Math.min(3, ng) / 2), d = Math.abs(lr - lg);
    return [1, a, lr, lg, r, g, d, a * lr, a * lg, a * r, a * g, a * d, a * a];
  }
  // 短い文章(どちらかの平均が300字未満)の式。字数は 50〜300字に収めて使う
  function lrXs(abs, nr, ng, LR, LG) {
    const c = (L) => Math.log(Math.min(300, Math.max(50, L)) / 150), a = (abs - 75) / 10, lr = c(LR), lg = c(LG), r = Math.log(Math.min(6, nr) / 4), g = Math.log(Math.min(3, ng) / 2), d = Math.abs(lr - lg);
    return [1, a, lr, lg, r, g, d, a * lr, a * lg, a * r, a * g, a * d, a * a];
  }
  function sameProb(abs, nr, ng, LR, LG) {
    if (!root.CALIB || abs == null || !TK || nr < 2 || LR < 50 || LG < 50) return null;
    const short = LR < 300 || LG < 300, M = short ? root.CALIB.lrS : root.CALIB.lr; if (!M) return null;
    const x = (short ? lrXs : lrX)(abs, nr, ng, LR, LG), z = Math.max(-M.cap, Math.min(M.cap, x.reduce((t, v, i) => t + v * M.w[i], 0)));
    return { p: 1 / (1 + Math.exp(-z)), lr: Math.exp(z) };
  }
  // 信頼度: 比べる2つの文章の合計字数(少ないほう)で、校正のブログの検証用の組を正しく判定できた割合
  // aA・aB は1本あたりの平均字数。どちらかが300字未満なら、短い文章の式の表を使う
  function reliability(tA, tB, aA, aB) {
    const T = root.CALIB && (aA < 300 || aB < 300 ? root.CALIB.relS : root.CALIB.rel); if (!T || !TK || !(tA > 0) || !(tB > 0) || aA < 50 || aB < 50) return null;
    const t = Math.min(tA, tB); for (const r of T) if (r.max == null || t < r.max) return r.acc; return null;
  }

  // ---- impostors法 / クラスタ / MDS / 校正 ----
  function rngOf(seed) {  // mulberry32(固定シードで結果を再現可能にする)
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function scalesOf(fam, active) {
    const sc = {};
    for (const f of active) { const D = fam[f], off = []; for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) off.push(D[i][j]); sc[f] = median(off) || 1; }
    return sc;
  }
  // 特徴量(観点ごとに半数)と偽者(半数)を毎回ランダムに選び、a-bがa-偽者・b-偽者のどれよりも近い割合
  function impScore(space, a, b, imps, iters, seed) {
    const { Zs, active, scale } = space, rng = rngOf(seed);
    if (imps.length < 2) return null;
    let win = 0, tot = 0;
    for (let t = 0; t < iters; t++) {
      const sel = {};
      for (const f of active) {
        const nc = Zs[f][0].length, cols = [];
        for (let c = 0; c < nc; c++) if (rng() < 0.5) cols.push(c);
        if (!cols.length && nc) cols.push(Math.floor(rng() * nc));
        sel[f] = cols;
      }
      const d = (i, j) => { let s = 0; for (const f of active) { const cs = sel[f]; if (!cs.length) continue; const zi = Zs[f][i], zj = Zs[f][j]; let u = 0; for (const c of cs) u += Math.abs(zi[c] - zj[c]); s += u / cs.length / scale[f]; } return s / active.length; };
      let sub = imps.filter(() => rng() < 0.5);
      if (sub.length < 2) sub = imps.slice(0, 2);
      const dab = d(a, b);
      let ma = Infinity, mb = Infinity;
      for (const m of sub) { ma = Math.min(ma, d(a, m)); mb = Math.min(mb, d(b, m)); }
      win += (dab < ma ? 1 : 0) + (dab < mb ? 1 : 0); tot += 2;
    }
    return win / tot;
  }

  // 平均連結法の階層クラスタリング -> {leaf} | {left,right,h}
  function cluster(D) {
    let cl = D.map((_, i) => ({ node: { leaf: i }, mem: [i] }));
    while (cl.length > 1) {
      let best = [0, 1, Infinity];
      for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) {
        let s = 0; for (const x of cl[i].mem) for (const y of cl[j].mem) s += D[x][y];
        const v = s / (cl[i].mem.length * cl[j].mem.length);
        if (v < best[2]) best = [i, j, v];
      }
      const [i, j, h] = best;
      const merged = { node: { left: cl[i].node, right: cl[j].node, h }, mem: [...cl[i].mem, ...cl[j].mem] };
      cl = cl.filter((_, k) => k !== i && k !== j); cl.push(merged);
    }
    return cl[0].node;
  }

  // 古典的多次元尺度構成法(2次元)
  function mds(D) {
    const n = D.length; if (n < 3) return D.map((_, i) => [i, 0]);
    const D2 = D.map((r) => r.map((v) => v * v)), rm = D2.map((r) => r.reduce((a, b) => a + b, 0) / n), tm = rm.reduce((a, b) => a + b, 0) / n;
    let B = D2.map((r, i) => r.map((v, j) => -0.5 * (v - rm[i] - rm[j] + tm)));
    const shift = Math.max(...B.map((r) => r.reduce((a, b) => a + Math.abs(b), 0)));
    const coords = Array.from({ length: n }, () => [0, 0]);
    for (let k = 0; k < 2; k++) {
      let v = Array.from({ length: n }, (_, i) => Math.sin(i + 1 + k * 7) + 0.1);
      for (let it = 0; it < 300; it++) {
        const w = B.map((r, i) => r.reduce((a, b, j) => a + b * v[j], 0) + shift * v[i]);
        const nr = Math.sqrt(w.reduce((a, b) => a + b * b, 0)) || 1; v = w.map((x) => x / nr);
      }
      const Bv = B.map((r) => r.reduce((a, b, j) => a + b * v[j], 0));
      const lam = v.reduce((a, x, i) => a + x * Bv[i], 0);
      for (let i = 0; i < n; i++) coords[i][k] = v[i] * Math.sqrt(Math.max(lam, 0));
      B = B.map((r, i) => r.map((x, j) => x - lam * v[i] * v[j]));
    }
    return coords;
  }

  function splitHalf(text) {
    const mid = Math.floor(text.length / 2), lim = Math.floor(text.length * 0.15);
    for (let d = 0; d <= lim; d++) for (const p of [mid + d, mid - d]) if (p > 0 && p < text.length && /[。\n]/.test(text[p - 1])) return [text.slice(0, p), text.slice(p)];
    return [text.slice(0, mid), text.slice(mid)];
  }

  // 校正: 同一文章の前半×後半(同一筆者)と別人ペアの距離を比べ、見分けられる度合い(AUC)を出す
  function calibrate(Q, C) {
    const src = [...Q.map((x) => ({ ...x, g: "A" })), ...C.map((x) => ({ ...x, g: "B" }))].filter((x) => norm(x.text).length >= 1600);
    if (src.length < 4) return null;
    const hv = [];
    src.forEach((x, k) => { const [a, b] = splitHalf(x.text); hv.push({ text: a, src: k, g: x.g }, { text: b, src: k, g: x.g }); });
    const { overall } = allDist(hv);
    const same = [], diff = [];
    for (let i = 0; i < hv.length; i++) for (let j = i + 1; j < hv.length; j++) {
      if (hv[i].src === hv[j].src) same.push(overall[i][j]);
      else if (!(hv[i].g === "A" && hv[j].g === "A")) diff.push(overall[i][j]);
    }
    let w = 0; for (const s of same) for (const d of diff) w += s < d ? 1 : s === d ? 0.5 : 0;
    return { n: src.length, auc: w / (same.length * diff.length), sameMed: median(same), diffMed: median(diff), nSame: same.length, nDiff: diff.length };
  }

  // ---- 特徴語(A群に偏る語・共有フレーズ) ----
  function keyness(Q, C) {
    const out = { words: null, phrases: [], nA: Q.length, nB: C.length };
    const fs = [...Q, ...C].map((x) => features(x.text)), fq = fs.slice(0, Q.length), fc = fs.slice(Q.length);
    const need = Math.min(2, Q.length);
    if (TK && fs.every((f) => f.__lex)) {
      const cnt = (arr) => { const m = new Map(), docs = new Map(); let N = 0;
        for (const f of arr) { const seen = new Set(); N += f.__lex.length;
          for (const { w, k } of f.__lex) { const key = k + "\u0001" + w; m.set(key, (m.get(key) || 0) + 1); seen.add(key); }
          for (const key of seen) docs.set(key, (docs.get(key) || 0) + 1); }
        return { m, docs, N }; };
      const A = cnt(fq), B = cnt(fc), a0 = 500, rows = [];
      for (const [key, a] of A.m) {
        const dA = A.docs.get(key) || 0; if (a < 3 || dA < need) continue;
        const b = B.m.get(key) || 0, al = (a0 * (a + b)) / (A.N + B.N);
        const lo = (x, N) => Math.log((x + al) / (N + a0 - x - al));
        const z = (lo(a, A.N) - lo(b, B.N)) / Math.sqrt(1 / (a + al) + 1 / (b + al));
        const [kind, w] = key.split("\u0001");
        rows.push({ kind, w, a, b, dA, dB: B.docs.get(key) || 0, z });
      }
      rows.sort((x, y) => y.z - x.z);
      out.words = {};
      for (const kd of ["固有名詞", "名詞", "動詞", "形容詞", "副詞"]) out.words[kd] = rows.filter((r) => r.kind === kd && r.z > 1.96).slice(0, 12);
    }
    // A群の複数本に出て、対照に1本も出ない文字列
    const tq = Q.map((x) => norm(x.text)), tc = C.map((x) => norm(x.text));
    const inA = (g) => tq.filter((t) => t.includes(g)).length, inB = (g) => tc.some((t) => t.includes(g));
    const L0 = 6, cand = new Set();
    for (const t of tq) { const seen = new Set(); for (let i = 0; i + L0 <= t.length; i++) seen.add(t.slice(i, i + L0)); for (const g of seen) cand.add(g); }
    const bset = new Set(); for (const t of tc) for (let i = 0; i + L0 <= t.length; i++) bset.add(t.slice(i, i + L0));
    const res = [];
    for (const g0 of cand) {
      if (res.length >= 150) break;
      if (bset.has(g0) || /^[、。！？!?]|[、。！？!?]$/.test(g0) || /^(.)\1+$/.test(g0) || res.some((r) => r.p.includes(g0))) continue;
      if (inA(g0) < need) continue;
      let g = g0; const ok = (x) => inA(x) >= need && !inB(x);
      const t0 = tq.find((t) => t.includes(g0)); let p = t0.indexOf(g0);
      while (g.length < 60 && p + g.length < t0.length && ok(t0.slice(p, p + g.length + 1))) g = t0.slice(p, p + g.length + 1);
      while (g.length < 60 && p > 0 && ok(t0.slice(p - 1, p + g.length))) { p--; g = t0.slice(p, p + g.length + 1); }
      g = g.replace(/^[、。！？!?]+|[、。！？!?]+$/g, "");
      if (g.length >= L0 && !res.some((r) => r.p.includes(g))) { for (let k = res.length - 1; k >= 0; k--) if (g.includes(res[k].p)) res.splice(k, 1); res.push({ p: g, nA: inA(g) }); }
    }
    out.phrases = res.sort((a, b) => b.p.length - a.p.length).slice(0, 15);
    return out;
  }

  // ---- テーマの偏り(話題の近さと、それを差し引いた文体の近さ) ----
  function topic(Q, C, D) {
    const items = [...Q, ...C], q = Q.length, fs = items.map((x) => features(x.text));
    if (!(TK && fs.every((f) => f.__lex))) return null;
    const STOP = new Set(["する", "いる", "ある", "なる", "できる", "いう", "くる", "れる", "ない", "思う"]);
    const docs = fs.map((f) => { const m = new Map(); for (const { w, k } of f.__lex) { if (k === "副詞" || STOP.has(w)) continue; m.set(w, (m.get(w) || 0) + 1); } return m; });
    const df = new Map(); docs.forEach((m) => { for (const w of m.keys()) df.set(w, (df.get(w) || 0) + 1); });
    const N = docs.length;
    const vec = docs.map((m) => { const v = new Map(); for (const [w, c] of m) v.set(w, Math.log1p(c) * (Math.log((1 + N) / (1 + df.get(w))) + 1)); return v; });
    const cos = (a, b) => { let d = 0, na = 0, nb = 0; for (const [w, x] of a) { na += x * x; const y = b.get(w); if (y) d += x * y; } for (const y of b.values()) nb += y * y; return na && nb ? d / Math.sqrt(na * nb) : 0; };
    const S = items.map((_, i) => items.map((_, j) => cos(vec[i], vec[j])));
    const ref = []; for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (!(i < q && j < q)) ref.push({ s: S[i][j], d: D[i][j] });
    const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
    const ms = mean(ref.map((r) => r.s)), md = mean(ref.map((r) => r.d));
    let sxx = 0, sxy = 0; for (const r of ref) { sxx += (r.s - ms) ** 2; sxy += (r.s - ms) * (r.d - md); }
    const b = sxx > 1e-12 ? sxy / sxx : 0, a = md - b * ms;
    const sdres = Math.sqrt(mean(ref.map((r) => (r.d - (a + b * r.s)) ** 2)));
    const sims = ref.map((r) => r.s).sort((x, y) => x - y);
    const pairs = [];
    for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
      const s = S[i][j], d = D[i][j], pred = a + b * s;
      const sub = ref.filter((r) => r.s >= s * 0.85);
      pairs.push({ a: Q[i].name, b: Q[j].name, sim: s, refMed: sims[Math.floor(sims.length / 2)], refMax: sims[sims.length - 1],
        topicPct: ref.filter((r) => r.s >= s - 1e-12).length / ref.length, obs: d, pred, z: sdres > 1e-9 ? (d - pred) / sdres : 0,
        matchedN: sub.length, matchedRank: sub.length >= 3 ? sub.filter((r) => r.d < d).length / sub.length : null });
    }
    const qq = [], qc = [], cc = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) (i < q && j < q ? qq : i < q ? qc : cc).push(S[i][j]);
    return { pairs, means: { qq: mean(qq), qc: mean(qc), cc: mean(cc) }, slope: b };
  }

  // 同じ文章の前後半から、観点ごとの信頼度(RELMAP)を求める
  function setRel(items) {
    RELMAP = null;
    const ext = items.map((x) => ({ name: x.name, text: x.text })), hp = [];
    items.forEach((x) => {
      if (norm(x.text).length < 1600) return;
      const sents = x.text.match(/[^。！？!?\n]+[。！？!?]*\n*/g) || [x.text];
      let acc = 0, cut = 0; for (let k = 0; k < sents.length; k++) { acc += sents[k].length; if (acc >= x.text.length / 2) { cut = acc; break; } }
      hp.push([ext.length, ext.length + 1]); ext.push({ name: x.name + "前", text: x.text.slice(0, cut) }, { name: x.name + "後", text: x.text.slice(cut) });
    });
    if (!hp.length) return;
    const { fam, active } = allDist(ext);
    RELMAP = famWeights(fam, active, hp).rel;
  }
  function compare(Q, C) {
    const items = [...Q, ...C], q = Q.length;
    setRel(items);
    const { fam, overall, feats, active, Zs, afeats } = allDist(items);
    const mats = { "総合": overall, ...fam };
    const refs = {};
    for (const key in mats) {
      refs[key] = [];
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (!(i < q && j < q)) refs[key].push(mats[key][i][j]);
    }
    const pairs = [];
    for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
      const row = { a: Q[i].name, b: Q[j].name, cells: {} };
      for (const key in mats) {
        const d = mats[key][i][j];
        const rf = refs[key], below = rf.filter((x) => x < d - 1e-12).length, tie = rf.filter((x) => Math.abs(x - d) <= 1e-12).length;
        row.cells[key] = { dist: d, rank: rf.every((x) => x < 1e-12) && d < 1e-12 ? null : (below + 0.5 * tie) / rf.length };
      }
      pairs.push(row);
    }
    // impostors法: A群のペア vs 対照(偽者)。対照どうしのペアが取るスコアを帰無分布として併記
    const space = { Zs, active, scale: scalesOf(fam, active) };
    const impIdx = C.map((_, k) => q + k), imp = [];
    const nullScores = [];
    const cp = []; for (let i = 0; i < impIdx.length; i++) for (let j = i + 1; j < impIdx.length; j++) cp.push([impIdx[i], impIdx[j]]);
    const pr = rngOf(777); cp.sort(() => pr() - 0.5);
    for (const [x, y] of cp.slice(0, 60)) { const sc = impScore(space, x, y, impIdx.filter((k) => k !== x && k !== y), 200, 1000 + x * 100 + y); if (sc !== null) nullScores.push(sc); }
    nullScores.sort((a, b) => a - b);
    for (let i = 0; i < q; i++) for (let j = i + 1; j < q; j++) {
      const sc = impScore(space, i, j, impIdx, 400, 5000 + i * 100 + j);
      imp.push({ a: Q[i].name, b: Q[j].name, score: sc, nullN: nullScores.length,
        nullGe: nullScores.length ? nullScores.filter((x) => x >= sc - 1e-12).length / nullScores.length : null,
        nullMed: nullScores.length ? nullScores[Math.floor(nullScores.length / 2)] : null, nullMax: nullScores.length ? nullScores[nullScores.length - 1] : null });
    }
    return { imp, D: overall, names: items.map((x) => x.name), nQ: q, pairs, keys: ["総合", ...active], refN: refs["総合"].length, callouts: feats.map((f) => f.__names || []), profile: feats.map((f, i) => ({ name: items[i].name, f: afeats[i] ? { ...f, ...afeats[i] } : f })) };
  }

  // 同一文章の前半×後半(同一筆者の目安。総合距離、1=集合内の典型的な距離)
  function selfSplit(items) {
    const out = [];
    for (const x of items) {
      const s = x.text; if (norm(s).length < 2000) continue;
      const h = Math.floor(s.length / 2);
      const { overall } = allDist([{ text: s.slice(0, h) }, { text: s.slice(h) }, ...items.filter((y) => y !== x)]);
      out.push({ name: x.name, dist: overall[0][1] });
    }
    return out;
  }

  root.Stylo = { grams, topicShared: (A, B) => topicSim(A, B, true), against, distances: (items) => allDist(items), rawFeatures: (text) => features(text), featureTable: (texts, f) => { const Fs = texts.map((t) => features(t)); const names = Object.keys(Fs[0][f] || {}); return { names, rows: Fs.map((F) => names.map((n) => (n.includes("/千字") ? Math.log1p(F[f][n]) : F[f][n]))) }; },
    featureValues: (text) => features(text), artFeatureValues: (art) => artFeatures(art),
    featureNames: (text) => { const F = features(text), o = {}; for (const f of FAMILIES) if (F[f] && typeof F[f] === "object") o[f] = Object.keys(F[f]); const art = parseArticle(text, { format: "plain" }), A = artFeatures(art); for (const f of ARTF) o[f] = Object.keys(A[f]); o[EMPHF] = Object.keys(emphFeatures({ len: 1000, text: "", spans: [], paras: [] }, EMKINDS)); return o; }, VERSION, FEATURE_FORMAT, TOKENIZER, freeze, thaw, words, cooc, topicSim, CONTENT: ["立場・評価の語", "呼称・敬称", "評価語の結びつき", "タイトル・キャプション"], colloc: (text) => { const F = features(text); return F.__colS || null; }, many, simple, reference, overlap, setExclude: (a) => { EXCL = new Set(a); }, setExcludeItems: (a) => { EXCLI = new Set(a || []); }, profileOf, rarity, pctOf, famDev, MLENS, MSEQ, lrX, lrXs, sameProb, reliability, showEmoji, PARA, setUserDict, userDict: () => UDICT.map((x) => ({ ...x })), USERPOS: Object.keys(UPOS), STANCE: ["立場・評価の語", "呼称・敬称", "評価語の結びつき", "タイトル・キャプション"], compare, selfSplit, calibrate, keyness, topic, parseArticle, cluster, mds, norm, FAMILIES, setTokenizer: (t) => { TK = t; cache.clear(); }, hasTokenizer: () => !!TK };
  if (typeof module !== "undefined") module.exports = root.Stylo;
})(typeof window !== "undefined" ? window : globalThis);
