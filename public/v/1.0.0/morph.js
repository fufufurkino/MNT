// 形態素解析の準備: 辞書(SudachiDict small)を取得・展開してブラウザに保存し、Sudachi(WASM版)を起動する。
// 辞書は /dict/ から取得する(Worker が配布元の GitHub Releases から取得して返す)。2回目からはブラウザの保存領域から読む。
import { SudachiStateless, TokenizeMode } from "./vendor/sudachi/sudachi.js";

const DICT_URL = "/dict/sudachidict-small-20260723.whl";
const DICT_ENTRY = /resources\/system\.dic$/;
const CACHE_NAME = "mnt-dict-sudachidict-small-20260723";
const CACHE_KEY = new URL("/__mnt_dict/system.dic", location.href).href;

// zip から1つのファイルを取り出す(tests/sudachi.js と同じ手順)
async function unzipOne(buf, re) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("辞書のファイルが壊れています");
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    if (re.test(name)) {
      const ln = dv.getUint16(off + 26, true), le = dv.getUint16(off + 28, true);
      const data = buf.subarray(off + 30 + ln + le, off + 30 + ln + le + comp);
      if (method === 0) return data;
      const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
      return new Uint8Array(await out.arrayBuffer());
    }
    p += 46 + nl + el + cl;
  }
  throw new Error("辞書のファイルが見つかりません");
}

async function download(onStatus) {
  const res = await fetch(DICT_URL);
  if (!res.ok || !res.body) throw new Error(`辞書を取得できませんでした(${res.status})`);
  const total = +res.headers.get("content-length") || 0;
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    onStatus("download", got, total);
  }
  const zip = new Uint8Array(got);
  let o = 0; for (const v of parts) { zip.set(v, o); o += v.length; }
  onStatus("unzip");
  return unzipOne(zip, DICT_ENTRY);
}

async function dictBytes(onStatus) {
  let cache = null;
  try { cache = await caches.open(CACHE_NAME); } catch (e) { /* 保存領域が使えない環境 */ }
  if (cache) {
    try { const hit = await cache.match(CACHE_KEY); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch (e) { /* 読めなければ取り直す */ }
  }
  onStatus("download", 0, 0);
  const dic = await download(onStatus);
  if (cache) {
    try {
      onStatus("save");
      // 過去の版を開くと別の辞書を使うことがあるため、他の版の辞書は消さない
      await cache.put(CACHE_KEY, new Response(dic, { headers: { "content-type": "application/octet-stream" } }));
    } catch (e) { /* 容量不足などで保存できなくても、そのまま使う */ }
  }
  return dic;
}

// onStatus(段階, 取得済みバイト, 全体のバイト): check → (download → unzip → save) → init
export async function loadMorph(onStatus = () => {}) {
  onStatus("check");
  const dic = await dictBytes(onStatus);
  onStatus("init");
  await new Promise((r) => setTimeout(r, 0)); // 表示を更新してから、重い初期化に入る
  const s = new SudachiStateless();
  s.initialize_from_bytes(dic);
  return (text) => JSON.parse(s.tokenize_stringified(text, TokenizeMode.A));
}
