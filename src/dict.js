// /dict/<名前> : 形態素解析の辞書を、配布元の GitHub Releases から取得して返す。
// 取得先は下の表に固定する(任意のURLは取得しない)。取得した辞書は Cloudflare のキャッシュに残す。
// 辞書を新しくするときは行を足し、古い行は消さない(古い版を再デプロイしたときに、当時の辞書を取得できるように)。
export const DICTS = {
  "sudachidict-small-20260723.whl":
    "https://github.com/WorksApplications/SudachiDict/releases/download/v20260723/sudachidict_small-20260723-py3-none-any.whl",
};
const ALLOW_HOSTS = /^(github\.com|release-assets\.githubusercontent\.com|objects\.githubusercontent\.com)$/;
const YEAR = 60 * 60 * 24 * 365;

export async function handleDict(req, ctx) {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("GETのみ", { status: 405 });
  const name = decodeURIComponent(new URL(req.url).pathname.replace(/^\/dict\//, ""));
  const src = DICTS[name];
  if (!src) return new Response("辞書が見つかりません", { status: 404 });

  const cache = caches.default;
  const key = new Request(new URL(`/dict/${name}`, req.url).href, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return req.method === "HEAD" ? new Response(null, hit) : hit;

  // 転送先も GitHub の配布用ホストに限る
  let url = src, res;
  for (let i = 0; i < 5; i++) {
    res = await fetch(url, { redirect: "manual", headers: { "user-agent": "mnt-dict-proxy" } });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, url);
      if (next.protocol !== "https:" || !ALLOW_HOSTS.test(next.hostname)) return new Response("転送先が不正です", { status: 502 });
      url = next.href; continue;
    }
    break;
  }
  if (!res.ok || !res.body) return new Response(`辞書を取得できませんでした(${res.status})`, { status: 502 });

  const out = new Response(res.body, {
    headers: {
      "content-type": "application/zip",
      "cache-control": `public, max-age=${YEAR}, immutable`,
      ...(res.headers.get("content-length") ? { "content-length": res.headers.get("content-length") } : {}),
    },
  });
  if (ctx && ctx.waitUntil) ctx.waitUntil(cache.put(key, out.clone()));
  return req.method === "HEAD" ? new Response(null, out) : out;
}
