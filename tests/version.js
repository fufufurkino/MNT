// 版の番号の食い違いを確かめる。実行: npm run verify:version
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const core = fs.readFileSync(path.join(root, "public", "core.js"), "utf8");
const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
const dict = fs.readFileSync(path.join(root, "src", "dict.js"), "utf8");
const ver = (core.match(/const VERSION = "([^"]+)"/) || [])[1];
const tok = (core.match(/const TOKENIZER = "([^"]+)"/) || [])[1] || "";
const dictName = "sudachidict-" + (tok.match(/small-\d{8}/) || [""])[0] + ".whl";
const morph = fs.readFileSync(path.join(root, "public", "morph.js"), "utf8");
const checks = [
  ["package.json と core.js の版が一致", pkg.version === ver, `${pkg.version} / ${ver}`],
  ["CHANGELOG.md にこの版の項目がある", new RegExp(`^## ${ver.replace(/\./g, "\\.")}\\b`, "m").test(changelog), ver],
  ["src/dict.js に、使用中の辞書の取得先がある", dict.includes(`"${dictName}"`), dictName],
  ["public/morph.js が、使用中の辞書を取得する", morph.includes(`/dict/${dictName}`), dictName],
];
// 保存済みの版は書き換えない: 同じ番号の版が保存済みなら、計算の部分が一致していること
const arch = path.join(root, "public", "v", ver || "");
if (ver && fs.existsSync(arch)) {
  for (const f of ["core.js", "calib.js", "modern.js", "morph.js"].filter((f) => fs.existsSync(path.join(arch, f))))
    checks.push([`保存済みの v${ver} と ${f} が一致(変えたなら版の番号を上げる)`, fs.readFileSync(path.join(arch, f), "utf8") === fs.readFileSync(path.join(root, "public", f), "utf8"), f]);
}
const vl = path.join(root, "public", "versions.json");
if (fs.existsSync(vl)) {
  const L = JSON.parse(fs.readFileSync(vl, "utf8"));
  for (const v of L.archived || []) checks.push([`versions.json の v${v} が public/v/ にある`, fs.existsSync(path.join(root, "public", "v", v, "index.html")), v]);
}
let ng = 0;
for (const [name, ok, detail] of checks) { if (!ok) { ng++; console.log("NG", name, "→", detail); } }
console.log(ng ? `NG ${ng}/${checks.length}` : `すべて一致(${checks.length} 件、v${ver})`);
process.exit(ng ? 1 : 0);
