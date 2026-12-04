// テスト・校正用: Node.js で、画面と同じ Sudachi(WASM版)と辞書を読み込む。
// 辞書は .cache/sudachidict/ に置く。なければ GitHub Releases から取得して展開する(src/dict.js と同じ版)。
const fs = require("fs"), path = require("path"), zlib = require("zlib");

const DICT_NAME = "sudachidict-small-20260723.whl";
const DICT_URL = "https://github.com/WorksApplications/SudachiDict/releases/download/v20260723/sudachidict_small-20260723-py3-none-any.whl";
const DICT_ENTRY = /resources\/system\.dic$/;
const CACHE = path.join(__dirname, "..", ".cache", "sudachidict", "system-small-20260723.dic");

// zip から1つのファイルを取り出す(public/morph.js と同じ手順)
function unzipOne(buf, re) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("zip ではありません");
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString("utf8");
    if (re.test(name)) {
      const ln = buf.readUInt16LE(off + 26), le = buf.readUInt16LE(off + 28);
      const data = buf.slice(off + 30 + ln + le, off + 30 + ln + le + comp);
      return method === 0 ? data : zlib.inflateRawSync(data);
    }
    p += 46 + nl + el + cl;
  }
  throw new Error("辞書が zip にありません");
}

async function dictBytes() {
  if (fs.existsSync(CACHE)) return fs.readFileSync(CACHE);
  const res = await fetch(DICT_URL);
  if (!res.ok) throw new Error("辞書を取得できませんでした: " + res.status);
  const dic = unzipOne(Buffer.from(await res.arrayBuffer()), DICT_ENTRY);
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, dic);
  return dic;
}

// Stylo.setTokenizer に渡す関数を返す
async function loadTokenizer() {
  const lib = await import(path.join(__dirname, "..", "public", "vendor", "sudachi", "sudachi.js"));
  const s = new lib.SudachiStateless();
  s.initialize_from_bytes(new Uint8Array(await dictBytes()));
  return (text) => JSON.parse(s.tokenize_stringified(text, lib.TokenizeMode.A));
}

module.exports = { loadTokenizer, unzipOne, DICT_NAME, DICT_URL };
