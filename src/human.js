// 人間の確認(Cloudflare Turnstile)。環境変数 TURNSTILE_SECRET と TURNSTILE_SITEKEY があるときだけ、/api/fetch に確認済みの印(30分有効)を求める。
// 印は、有効期限とその HMAC だけを入れた Cookie。サーバーには何も記録しない。
const enc = new TextEncoder(), TTL = 1800;
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...h } });
async function sign(secret, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
  return btoa(String.fromCharCode(...s)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const on = (env) => !!(env && env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY);
export async function human(req, env) {
  if (!on(env)) return true;
  const c = (req.headers.get("cookie") || "").match(/(?:^|;\s*)mnt_h=(\d+)\.([\w-]+)/);
  if (!c || +c[1] < Date.now() / 1000) return false;
  return (await sign(env.TURNSTILE_SECRET, c[1])) === c[2];
}
export async function verify(req, env) {
  // GET: 2つの値が Worker に届いているか(値そのものは返さない)
  if (req.method === "GET") return json({ TURNSTILE_SECRET: !!(env && env.TURNSTILE_SECRET), TURNSTILE_SITEKEY: !!(env && env.TURNSTILE_SITEKEY) });
  if (req.method !== "POST") return json({ error: "POSTのみ" }, 405);
  if (!on(env)) return json({ ok: true });
  let token = ""; try { token = String((await req.json()).token || ""); } catch {}
  if (!token) return json({ error: "確認の結果がありません" }, 400);
  let j = {};
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: req.headers.get("cf-connecting-ip") || undefined }) });
    j = await r.json();
  } catch {}
  if (!j.success || (j.hostname && j.hostname !== new URL(req.url).hostname)) return json({ error: "確認できませんでした" }, 403);
  const exp = String(Math.floor(Date.now() / 1000) + TTL);
  return json({ ok: true }, 200, { "set-cookie": `mnt_h=${exp}.${await sign(env.TURNSTILE_SECRET, exp)}; Path=/api; Max-Age=${TTL}; HttpOnly; Secure; SameSite=Strict` });
}
