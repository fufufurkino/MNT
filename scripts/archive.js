// 今の版の画面・計算・校正を public/v/<版>/ に複製して残し、版の一覧 public/versions.json を更新する。
// 公開した版は、その後も /v/<版>/ でそのまま使える。保存ファイルを開くと、作った版に切り替わる。
// 実行: npm run archive
const fs = require("fs"), path = require("path");
const pub = path.join(__dirname, "..", "public");
const core = fs.readFileSync(path.join(pub, "core.js"), "utf8");
const ver = (core.match(/const VERSION = "([^"]+)"/) || [])[1];
if (!ver) { console.error("core.js から版を読めませんでした"); process.exit(1); }
const dest = path.join(pub, "v", ver);
const listPath = path.join(pub, "versions.json");
const list = fs.existsSync(listPath) ? JSON.parse(fs.readFileSync(listPath, "utf8")) : { latest: ver, archived: [] };

if (fs.existsSync(dest)) {
  console.error(`v${ver} はすでに保存されています(public/v/${ver})。保存した版は書き換えません。版の番号を上げてください。`);
  process.exit(1);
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
