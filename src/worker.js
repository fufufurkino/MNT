import { handle } from "./fetch-note.js";
import { handleDict } from "./dict.js";
import { human, verify } from "./human.js";

export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (path === "/api/verify") return verify(req, env);
    if (path === "/api/fetch") return (await human(req, env)) ? handle(req) : new Response(JSON.stringify({ error: "人間の確認が必要です", human: true, sitekey: env.TURNSTILE_SITEKEY }), { status: 403, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    if (path.startsWith("/dict/")) return handleDict(req, ctx);
    return env.ASSETS.fetch(req);
  },
};
