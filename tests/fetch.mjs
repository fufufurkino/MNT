// /api/fetch の振り分けを、通信を差し替えて確かめる(実際の通信はしない)。 実行: node tests/fetch.mjs
import { handle } from "../src/fetch-note.js";
import { human, verify } from "../src/human.js";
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
r = await call("https://other.example.jp/a"); eq("一般のサイト", r.s, 200);
mock([[/wp-json/, "x", "text/plain", 404], [/other\.example\.jp/, `<html><body><script>var x=1</script><!-- c --><article>${P}</article></body></html>`]]);
r = await call("https://other.example.jp/a"); eq("スクリプトは返さない", /<script|<!--/.test(r.j.html), false);
// X: oEmbed。URL・メンション・ハッシュタグ・画像リンクを除く
const J = "application/json";
mock([[/publish\.x\.com\/oembed/, { html: '<blockquote class="twitter-tweet"><p lang="ja" dir="ltr">今日は晴れ。<a href="https://t.co/a">https://t.co/a</a> @bob さんと <a href="#">#散歩</a> pic.twitter.com/xyz</p>&mdash; A (@alice) <a href="#">Dec 1</a></blockquote>' }, J]]);
r = await call("https://x.com/alice/status/123"); eq("x", r.s, 200); eq("x text", /今日は晴れ。/.test(r.j.html) && !/t\.co|bob|散歩|pic\./.test(r.j.html), true);
mock([]); eq("x profile", (await call("https://x.com/alice")).s, 400);
// Threads: og:description
mock([[/threads\.com\/@a\/post\/C1/, '<html><head><meta property="og:description" content="スレッズの本文です。"></head></html>']]);
r = await call("https://www.threads.com/@a/post/C1"); eq("threads", r.s, 200); eq("threads text", /スレッズの本文です。/.test(r.j.html), true);
mock([]); eq("threads profile", (await call("https://www.threads.net/@a")).s, 400);
// Bluesky: 投稿とプロフィール(再投稿は除く)
mock([[/getPostThread/, { thread: { post: { record: { text: "ブルースカイの投稿です。" } } } }, J]]);
r = await call("https://bsky.app/profile/a.bsky.social/post/3abc"); eq("bsky post", r.s, 200); eq("bsky post text", /ブルースカイの投稿です。/.test(r.j.html), true);
mock([[/getAuthorFeed/, { feed: [{ post: { record: { text: "一つ目の投稿です。" } } }, { reason: { $type: "repost" }, post: { record: { text: "他人の投稿です。" } } }, { post: { record: { text: "二つ目の投稿です。" } } }] }, J]]);
r = await call("https://bsky.app/profile/a.bsky.social"); eq("bsky profile", r.s, 200); eq("bsky posts", JSON.stringify(r.j.posts), JSON.stringify(["一つ目の投稿です。", "二つ目の投稿です。"]));
// Mastodon: nodeinfo で確かめてから API
const NI = (sw) => [[/\.well-known\/nodeinfo$/, { links: [{ href: "https://m.example.jp/nodeinfo/2.0" }] }, J], [/\/nodeinfo\/2\.0$/, { software: { name: sw } }, J]];
mock([...NI("mastodon"), [/api\/v1\/statuses\/111/, { content: "<p>マストドンの投稿です。<br>二行目です。</p>" }, J]]);
r = await call("https://m.example.jp/@u/111"); eq("mastodon post", r.s, 200); eq("mastodon text", /マストドンの投稿です。.*二行目です。/s.test(r.j.html), true);
mock([...NI("mastodon"), [/accounts\/lookup/, { id: "9" }, J], [/accounts\/9\/statuses(?!.*max_id)/, [{ id: "5", content: "<p>トゥートその一です。</p>" }, { id: "4", reblog: {}, content: "" }], J]]);
r = await call("https://m.example.jp/@u"); eq("mastodon profile", r.s, 200); eq("mastodon posts", JSON.stringify(r.j.posts), JSON.stringify(["トゥートその一です。"]));
// Misskey: POST の API
mock([...NI("misskey"), [/api\/notes\/show/, { text: "ミスキーのノートです。$[x2 大きく]:igyo:", user: { username: "u" } }, J]]);
r = await call("https://m.example.jp/notes/9abc"); eq("misskey note", r.s, 200); eq("misskey text", /ミスキーのノートです。大きく⟦igyo⟧/.test(r.j.html) && !/\$\[/.test(r.j.html), true);
mock([...NI("misskey"), [/api\/users\/show/, { id: "u1" }, J], [/api\/users\/notes/, [{ id: "n1", text: "ノートその一です。" }, { id: "n2", text: null }, { id: "n3", text: "返信です。", replyId: "x" }], J]]);
r = await call("https://m.example.jp/@u"); eq("misskey profile", r.s, 200); eq("misskey posts", JSON.stringify(r.j.posts), JSON.stringify(["ノートその一です。"]));
// MediaWiki: generator と EditURI を見て action=parse
mock([[/wp-json/, "x", "text/plain", 404], [/api\.php\?action=parse/, { parse: { displaytitle: "記事名", text: '<div class="mw-parser-output"><p>ウィキの本文です。</p></div>' } }, J],
  [/wiki\.example\.jp\/wiki\//, `<html><head><meta name="generator" content="MediaWiki 1.43"><link rel="EditURI" type="application/rsd+xml" href="//wiki.example.jp/w/api.php?action=rsd"><script>RLCONF={"wgPageName":"記事名"};</script></head><body><p>x</p></body></html>`]]);
r = await call("https://wiki.example.jp/wiki/記事名"); eq("mediawiki", r.s, 200); eq("mediawiki body", /<h1>記事名<\/h1>.*ウィキの本文です。/s.test(r.j.html), true);
// 転送先が内部アドレスなら拒否
globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/x" } });
r = await call("https://note.com/u/n/abc"); eq("内部への転送", r.s, 502);
// 人間の確認: 秘密鍵がなければ素通り。あれば、確認の結果から作った Cookie だけを通す
const ENV = { TURNSTILE_SECRET: "s" }, rq = (c) => new Request("https://mnt.example.jp/api/fetch?url=x", { headers: c ? { cookie: c } : {} });
eq("確認なし(鍵なし)", await human(rq(), {}), true);
eq("確認なし(鍵あり)", await human(rq(), ENV), false);
globalThis.fetch = async () => new Response(JSON.stringify({ success: true, hostname: "mnt.example.jp" }), { headers: { "content-type": "application/json" } });
let v = await verify(new Request("https://mnt.example.jp/api/verify", { method: "POST", body: JSON.stringify({ token: "t" }) }), ENV);
const ck = (v.headers.get("set-cookie") || "").split(";")[0];
eq("確認の Cookie", /^mnt_h=\d+\.[\w-]+$/.test(ck), true);
eq("確認済み", await human(rq(ck), ENV), true);
eq("改ざん", await human(rq(ck.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), ENV), false);
eq("期限切れ", await human(rq(ck.replace(/=\d+/, "=1")), ENV), false);
globalThis.fetch = async () => new Response(JSON.stringify({ success: false }), { headers: { "content-type": "application/json" } });
v = await verify(new Request("https://mnt.example.jp/api/verify", { method: "POST", body: JSON.stringify({ token: "t" }) }), ENV);
eq("確認の失敗", v.status, 403);
globalThis.fetch = async () => new Response(JSON.stringify({ success: true, hostname: "other.example" }), { headers: { "content-type": "application/json" } });
v = await verify(new Request("https://mnt.example.jp/api/verify", { method: "POST", body: JSON.stringify({ token: "t" }) }), ENV);
eq("別のサイトの確認", v.status, 403);
console.log(fails ? `NG ${fails}/${n}` : `すべて一致(${n} 件)`); process.exit(fails ? 1 : 0);
