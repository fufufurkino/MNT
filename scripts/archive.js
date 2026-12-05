// 今の版の画面・計算・校正を public/v/<版>/ に複製して残し、版の一覧 public/versions.json を更新する。
// 公開した版は、その後も /v/<版>/ でそのまま使える。保存ファイルを開くと、作った版に切り替わる。
// 実行: npm run archive。最新の版と同じ番号なら上書きする。
const fs = require("fs"), path = require("path");
const pub = path.join(__dirname, "..", "public");
const core = fs.readFileSync(path.join(pub, "core.js"), "utf8");
const ver = (core.match(/const VERSION = "([^"]+)"/) || [])[1];
if (!ver) { console.error("core.js から版を読めませんでした"); process.exit(1); }
const dest = path.join(pub, "v", ver);
const listPath = path.join(pub, "versions.json");
const list = fs.existsSync(listPath) ? JSON.parse(fs.readFileSync(listPath, "utf8")) : { latest: ver, archived: [] };

// 最新の版だけは上書きできる(同じ日の小さな修正)。それより前の版は書き換えない。
if (fs.existsSync(dest)) {
  if (ver !== list.latest) { console.error(`v${ver} はすでに保存されています(public/v/${ver})。最新でない版は書き換えません。`); process.exit(1); }
  fs.rmSync(dest, { recursive: true });
}
const SKIP = new Set(["v", "versions.json", "_headers"]);
fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(pub)) {
  if (SKIP.has(name)) continue;
  fs.cpSync(path.join(pub, name), path.join(dest, name), { recursive: true });
}
const cmp = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
list.archived = [...new Set([...(list.archived || []), ver])].sort(cmp);
list.latest = list.archived.reduce((m, v) => (cmp(v, m) > 0 ? v : m), list.latest || ver);
fs.writeFileSync(listPath, JSON.stringify(list, null, 2) + "\n");
console.log(`v${ver} を public/v/${ver}/ に保存しました。最新: v${list.latest}、保存済み: ${list.archived.map((v) => "v" + v).join(", ")}`);
