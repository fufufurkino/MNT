// /api/fetch の振り分けを、通信を差し替えて確かめる(実際の通信はしない)。 実行: node tests/fetch.mjs
import { handle } from "../src/fetch-note.js";
let fails = 0, n = 0;
const eq = (name, a, b) => { n++; if (a !== b) { fails++; console.log("NG", name, "→", a, "期待:", b); } };
const P = "<p>本文です。</p>".repeat(6);
const mock = (routes) => { globalThis.fetch = async (href) => { const hit = routes.find(([re]) => re.test(href)); globalThis.LOG.push(href); if (!hit) return new Response("no", { status: 404 }); const [, body, type = "text/html", status = 200] = hit; return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } }); }; };
const call = async (u, method = "GET") => { globalThis.LOG = []; const r = await handle(new Request("https://x/api/fetch?url=" + encodeURIComponent(u), { method })); return { s: r.status, j: await r.json() }; };

// 拒否
for (const [u, st] of [["https://127.0.0.1/a", 400], ["https://localhost/a", 400], ["http://note.com/a", 400], ["https://10.0.0.1/a", 400], ["https://intranet/a", 400], ["https://foo.internal/a", 400], ["https://example.com:8443/a", 400], ["x", 400], ["https://[::1]/a", 400]]) { mock([]); eq("拒否 " + u, (await call(u)).s, st); }
eq("POST", (await call("https://note.com/a", "POST")).s, 405);

// note / ameba はHTMLのみ
mock([[/note\.com/, `<html><article>${P}</article></html>`]]); let r = await call("https://note.com/u/n/abc"); eq("note", r.s, 200); eq("note html", /本文です/.test(r.j.html), true);
mock([[/ameblo\.jp/, `<html><body>${P}</body></html>`]]); r = await call("https://ameblo.jp/u/entry-1.html"); eq("ameba", r.s, 200);

// はてなブログ: HTML。独自ドメインは data-brand で受け付ける
mock([[/hatenablog\.com/, `<html data-brand="hatenablog"><article>${P}</article></html>`]]); r = await call("https://u.hatenablog.com/entry/2026/12/03/1"); eq("hatena", r.s, 200); eq("hatena no api", LOG.some((x) => /wp-json/.test(x)), false);
mock([[/wp-json/, "x", "text/plain", 404], [/my\.example\.jp/, `<html data-brand="hatenablog"><body><article>${P}</article></body></html>`]]); r = await call("https://my.example.jp/entry/1"); eq("hatena custom domain", r.s, 200);

// Zenn: HTMLが使えない → API
mock([[/zenn\.dev\/api\/articles\/abc/, { article: { title: "題名", body_html: "<p>本文です。</p>" } }, "application/json"], [/zenn\.dev\/u\/articles/, "<html><body><div id=__next></div></body></html>"]]);
r = await call("https://zenn.dev/u/articles/abc"); eq("zenn api", r.s, 200); eq("zenn title", /<h1>題名<\/h1>/.test(r.j.html), true);
mock([[/zenn\.dev\/u\/articles/, `<html><article>${P}</article></html>`]]); r = await call("https://zenn.dev/u/articles/abc"); eq("zenn html", r.s, 200); eq("zenn html first (no api)", LOG.some((x) => /\/api\//.test(x)), false);
mock([]); eq("zenn book", (await call("https://zenn.dev/u/books/x")).s, 400);

// Qiita
mock([[/qiita\.com\/api\/v2\/items\/0123abcd/, { title: "T", rendered_body: "<p>本文です。</p>" }, "application/json"], [/qiita\.com\/u\/items/, "<html><body></body></html>"]]);
r = await call("https://qiita.com/u/items/0123abcd"); eq("qiita api", r.s, 200);
mock([[/qiita\.com\/u\/items/, `<html><main>${P}</main></html>`]]); r = await call("https://qiita.com/u/items/0123abcd"); eq("qiita html", r.s, 200);
mock([]); eq("qiita tag page", (await call("https://qiita.com/tags/x")).s, 400);

// WordPress: REST優先
const long = "<p>" + "あ".repeat(80) + "</p>";
mock([[/blog\.example\.jp\/wp-json\/wp\/v2\/posts\?slug=hello/, [{ title: { rendered: "こんにちは" }, content: { rendered: long } }], "application/json"]]);
r = await call("https://blog.example.jp/2026/12/hello/"); eq("wp rest", r.s, 200); eq("wp title", /<h1>こんにちは<\/h1>/.test(r.j.html), true);
mock([[/wp-json/, "x", "text/plain", 404], [/blog\.example\.jp\/hello/, `<html><head><link href="/wp-content/themes/a.css"></head><body><article>${P}</article></body></html>`]]);
r = await call("https://blog.example.jp/hello"); eq("wp html fallback", r.s, 200);
mock([[/wp-json/, "x", "text/plain", 404], [/other\.example\.jp/, `<html><body><article>${P}</article></body></html>`]]);
r = await call("https://other.example.jp/a"); eq("非WordPressは拒否", r.s, 400);
// 転送先が内部アドレスなら拒否
globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/x" } });
r = await call("https://note.com/u/n/abc"); eq("内部への転送", r.s, 502);
console.log(fails ? `NG ${fails}/${n}` : `すべて一致(${n} 件)`); process.exit(fails ? 1 : 0);
