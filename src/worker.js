import { handle } from "./fetch-note.js";
import { handleDict } from "./dict.js";

export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (path === "/api/fetch") return handle(req);
    if (path.startsWith("/dict/")) return handleDict(req, ctx);
    return env.ASSETS.fetch(req);
  },
};
