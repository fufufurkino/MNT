// /api/fetch?url=... : 公開されている文章を中継する。
// 対応: note / Ameba ブログ / はてなブログ / Zenn / Qiita / WordPress(wordpress.com と、自分で立てたWordPress)の記事、
// X・Threads の投稿、Bluesky・Mastodon・Misskey の投稿とプロフィール(プロフィールは本人の最新の投稿。返信・再投稿を除く)。
// それ以外の公開サイトはページの HTML を返し、本文の切り出しはブラウザ側(extract.js)が行う。
// 保存・ログ記録はしない。取得できるのは、上のサイトの文章だけ(SSRF対策のため、ホスト名と転送先を毎回確かめる)。
const MAX = 3 * 1024 * 1024;
const UA = "mnt/1.0 (single-article fetch for user)";
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const esc = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wrap = (title, html) => `<article><h1>${esc(title)}</h1>${html || ""}</article>`;

class Fail extends Error { constructor(msg, status = 502, extra = {}) { super(msg); this.status = status; this.extra = extra; } }

// 公開されたホスト名か(IPアドレス・内部名・ポート指定は不可)
const publicHost = (u) => {
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.port || u.username || u.password) return false;
  if (!h.includes(".") || h.startsWith("[") || /^\d+(\.\d+){3}$/.test(h)) return false;
  if (/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|test|invalid|example)$/.test(h)) return false;
  return /^[a-z0-9.-]+$/.test(h);
};
// どのサイトか。決まったサイト以外の公開サイトは "wp"(WordPress の API を試してから、ページの HTML)
const kindOf = (u) => {
  if (!publicHost(u)) return null;
  const h = u.hostname.toLowerCase();
  if (h === "note.com" || h.endsWith(".note.com")) return "note";
  if (h === "ameblo.jp" || h === "s.ameblo.jp") return "ameba";
  if (/(^|\.)(hatenablog\.(com|jp)|hateblo\.jp|hatenadiary\.(jp|com|org))$/.test(h)) return "hatena";
  if (h === "zenn.dev") return "zenn";
  if (h === "qiita.com") return "qiita";
  if (/^(www\.|mobile\.)?(x|twitter)\.com$/.test(h)) return "x";
  if (/^(www\.)?threads\.(net|com)$/.test(h)) return "threads";
  if (h === "bsky.app") return "bsky";
  if (/^\/(@[^/]+(\/\d+)?|notes\/[0-9a-z]+|users\/[^/]+(\/statuses\/\d+)?)\/?$/i.test(u.pathname)) return "fedi";
  return "wp";
};

async function get(href, accept, body) {
  let cur = new URL(href);
  for (let i = 0; i < 4; i++) {
    let res;
    const init = { redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "user-agent": UA, accept, "accept-language": "ja" } };
    if (body) { init.method = "POST"; init.headers["content-type"] = "application/json"; init.body = JSON.stringify(body); }
    try { res = await fetch(cur.href, init); }
    catch { throw new Fail("取得に失敗しました(タイムアウト等)"); }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      let n; try { n = new URL(res.headers.get("location"), cur); } catch { throw new Fail("リダイレクト先が不正です"); }
      if (!kindOf(n)) throw new Fail("許可されていない場所へ転送されました");
      cur = n; continue;
    }
    return { res, url: cur };
  }
  throw new Fail("転送が多すぎます");
}
async function text(res) {
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX) throw new Fail("ページが大きすぎます");
  return new TextDecoder("utf-8").decode(buf);
}
async function getJson(href, body) {
  try {
    const { res } = await get(href, "application/json", body);
    if (!res.ok || !/json/i.test(res.headers.get("content-type") || "")) return null;
    return JSON.parse(await text(res));
  } catch (e) { if (e instanceof Fail && /大きすぎ/.test(e.message)) throw e; return null; }
}

const hasBody = (html) => /<article[\s>]/i.test(html) || (html.match(/<p[\s>]/gi) || []).length >= 5;
const NOBODY = "本文がHTMLに含まれていません(JavaScriptで描画されるページの可能性)。ブラウザで開いて article 要素の outerHTML を貼ってください";

async function page(u, gen) {
  const { res, url } = await get(u.href, "text/html");
  if (!res.ok) throw new Fail(`相手のサイトが ${res.status} を返しました`);
  if (!/text\/html/i.test(res.headers.get("content-type") || "")) throw new Fail("HTMLではありません");
  const html = await text(res);
  if (gen && /<meta[^>]+name=["']generator["'][^>]+MediaWiki/i.test(html)) { const r = await mediawiki(url, html); if (r) return r; }
  // 独自ドメインのはてなブログも、ここで受け付ける
  if (!hasBody(html)) throw new Fail(NOBODY, 422, { html: "" });
  // 本文の切り出しに要らないもの(スクリプト・スタイル・埋め込みなど)は返さない
  return { url: url.href, html: html.replace(/<(script|style|noscript|template|svg|iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "") };
}

// Zenn: /ユーザー/articles/スラッグ
async function zenn(u) {
  const m = u.pathname.match(/^\/[^/]+\/articles\/([^/?#]+)\/?$/);
  if (!m) throw new Fail("Zenn は、記事のURL(zenn.dev/ユーザー名/articles/…)を入れてください", 400);
  try { return await page(u, false); } catch (e) { if (!(e instanceof Fail) || e.status === 400) throw e; }
  const j = await getJson(`https://zenn.dev/api/articles/${m[1]}`);
  const a = j && j.article;
  if (!a || !a.body_html) throw new Fail("Zenn の記事を取得できませんでした");
  return { url: u.href, html: wrap(a.title, a.body_html) };
}
// Qiita: /ユーザー/items/ID
async function qiita(u) {
  const m = u.pathname.match(/^\/(?:[^/]+\/)?items\/([0-9a-f]+)\/?$/i);
  if (!m) throw new Fail("Qiita は、記事のURL(qiita.com/ユーザー名/items/…)を入れてください", 400);
  try { return await page(u, false); } catch (e) { if (!(e instanceof Fail) || e.status === 400) throw e; }
  const j = await getJson(`https://qiita.com/api/v2/items/${m[1]}`);
  if (!j || !j.rendered_body) throw new Fail("Qiita の記事を取得できませんでした(取得回数の制限の可能性があります)");
  return { url: u.href, html: wrap(j.title, j.rendered_body) };
}
// その他のサイト: WordPress の REST API(/wp-json)を先に試し、だめならページの HTML(MediaWiki ならその API)
async function wordpress(u) {
  const segs = u.pathname.split("/").filter(Boolean), base = `${u.origin}/wp-json/wp/v2`;
  const pid = u.searchParams.get("p") || u.searchParams.get("page_id");
  const tries = [];
  if (pid && /^\d+$/.test(pid)) tries.push(`${base}/posts/${pid}?_fields=title,content`, `${base}/pages/${pid}?_fields=title,content`);
  else if (segs.length) {
    let slug = segs[segs.length - 1]; try { slug = decodeURIComponent(slug); } catch {}
    slug = slug.replace(/\.html?$/i, "");
    tries.push(`${base}/posts?slug=${encodeURIComponent(slug)}&_fields=title,content`, `${base}/pages?slug=${encodeURIComponent(slug)}&_fields=title,content`);
  }
  for (const t of tries) {
    const j = await getJson(t), p = Array.isArray(j) ? j[0] : j;
    if (p && p.content && typeof p.content.rendered === "string" && p.content.rendered.length > 50) return { url: u.href, html: wrap(p.title && p.title.rendered ? p.title.rendered.replace(/<[^>]*>/g, "") : "", p.content.rendered) };
  }
  return page(u, true);
}

// ---- SNS ----
// 投稿の本文から、URL・@メンション・ハッシュタグを除く(他人の名前や話題の札が文体に混ざらないように)。カスタム絵文字 :名前: は ⟦名前⟧ に直す(core.js が1つの記号として数える)
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };
const unhtml = (h) => String(h || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const clean = (t) => String(t || "").replace(/https?:\/\/\S+/g, "").replace(/(^|[^\w@])@[\w.-]+(@[\w.-]+)?/g, "$1").replace(/(^|\s)[#＃][^\s#＃]+/g, "$1").replace(/\bpic\.(twitter|x)\.com\/\S+/g, "").replace(/:([\w+-]+):/g, "⟦$1⟧").replace(/\$\[[\w.,=]+ ?([^\[\]]*)\]/g, "$1").replace(/\$\[[\w.,=]+ ?([^\[\]]*)\]/g, "$1").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const one = (url, title, t) => { const b = clean(t); if (!b) throw new Fail("投稿に本文がありません", 422); return { url, html: wrap(title, b.split("\n").map((l) => `<p>${esc(l)}</p>`).join("")) }; };
const many = (url, title, arr) => { const posts = arr.map(clean).filter((t) => t.length >= 5); if (!posts.length) throw new Fail("本文のある投稿が見つかりません", 422); return { url, title, posts }; };
const MAXP = 100;

// X: 投稿の URL だけ。公式の oEmbed(認証なし)から本文を取る
async function xpost(u) {
  const m = u.pathname.match(/^\/([A-Za-z0-9_]+)\/status(?:es)?\/(\d+)/);
  if (!m) throw new Fail("X は、投稿のURL(x.com/ユーザー名/status/…)を入れてください。プロフィールには対応していません", 400);
  const j = await getJson(`https://publish.x.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(`https://twitter.com/${m[1]}/status/${m[2]}`)}`);
  const p = j && typeof j.html === "string" && j.html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!p) throw new Fail("X の投稿を取得できませんでした(非公開・削除済みの可能性があります)");
  return one(u.href, "@" + m[1], unhtml(p[1]));
}
// Threads: 投稿の URL だけ。ページの og:description、なければ oEmbed から本文を取る
async function threads(u) {
  const m = u.pathname.match(/^\/@([^/]+)\/post\/([^/?#]+)/);
  if (!m) throw new Fail("Threads は、投稿のURL(threads.com/@ユーザー名/post/…)を入れてください。プロフィールには対応していません", 400);
  try {
    const { res } = await get(u.href, "text/html");
    if (res.ok) { const d = (await text(res)).match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i); if (d && unhtml(d[1]).trim()) return one(u.href, "@" + m[1], unhtml(d[1])); }
  } catch (e) { if (e instanceof Fail && /大きすぎ/.test(e.message)) throw e; }
  const j = await getJson(`https://graph.threads.net/v1.0/oembed?url=${encodeURIComponent(`https://www.threads.com/@${m[1]}/post/${m[2]}`)}`);
  const h = j && typeof j.html === "string" ? unhtml(j.html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, "")) : "";
  if (!h.trim()) throw new Fail("Threads の投稿を取得できませんでした");
  return one(u.href, "@" + m[1], h);
}
// Bluesky: 公開 API(認証なし)。投稿は1件、プロフィールは返信・再投稿を除く最新の投稿
async function bsky(u) {
  const m = u.pathname.match(/^\/profile\/([^/]+)(?:\/post\/([^/?#]+))?\/?$/);
  if (!m) throw new Fail("Bluesky は、投稿かプロフィールのURL(bsky.app/profile/…)を入れてください", 400);
  const api = "https://public.api.bsky.app/xrpc/", actor = decodeURIComponent(m[1]);
  if (m[2]) {
    const j = await getJson(`${api}app.bsky.feed.getPostThread?depth=0&parentHeight=0&uri=${encodeURIComponent(`at://${actor}/app.bsky.feed.post/${m[2]}`)}`);
    const r = j && j.thread && j.thread.post && j.thread.post.record;
    if (!r) throw new Fail("Bluesky の投稿を取得できませんでした");
    return one(u.href, "@" + actor, r.text);
  }
  const out = []; let cursor = "";
  for (let i = 0; i < 4 && out.length < MAXP; i++) {
    const j = await getJson(`${api}app.bsky.feed.getAuthorFeed?filter=posts_no_replies&limit=100&actor=${encodeURIComponent(actor)}${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
    if (!j || !Array.isArray(j.feed)) break;
    for (const it of j.feed) if (!it.reason && it.post && it.post.record && it.post.record.text) out.push(it.post.record.text);
    if (!j.cursor) break; cursor = j.cursor;
  }
  if (!out.length) throw new Fail("Bluesky の投稿を取得できませんでした");
  return many(u.href, "@" + actor, out.slice(0, MAXP));
}
// Mastodon・Misskey など: どのソフトかを nodeinfo で確かめてから、それぞれの公開 API を使う
const MASTO = /^(mastodon|hometown|fedibird|pleroma|akkoma|gotosocial|glitch-?soc)$/i, MISS = /^(misskey|sharkey|firefish|calckey|cherrypick|iceshrimp|foundkey|meisskey)$/i;
async function software(u) {
  const j = await getJson(`${u.origin}/.well-known/nodeinfo`);
  const l = j && Array.isArray(j.links) ? j.links.map((x) => x && x.href).find((h) => { try { const n = new URL(h); return n.hostname === u.hostname && n.protocol === "https:"; } catch { return false; } }) : null;
  const n = l && await getJson(l);
  return n && n.software && n.software.name ? String(n.software.name) : "";
}
async function mastodon(u) {
  const o = u.origin, path = u.pathname.replace(/\/$/, "");
  let m = path.match(/^\/@([^/]+)\/(\d+)$/) || path.match(/^\/users\/([^/]+)\/statuses\/(\d+)$/);
  if (m) {
    const s = await getJson(`${o}/api/v1/statuses/${m[2]}`);
    if (!s || typeof s.content !== "string") throw new Fail("投稿を取得できませんでした(サーバーが公開 API を制限している可能性があります)");
    return one(u.href, "@" + m[1], unhtml(s.content));
  }
  m = path.match(/^\/@([^/]+)$/) || path.match(/^\/users\/([^/]+)$/);
  if (!m) throw new Fail("投稿かプロフィールのURLを入れてください", 400);
  const a = await getJson(`${o}/api/v1/accounts/lookup?acct=${encodeURIComponent(m[1])}`);
  if (!a || !a.id) throw new Fail("アカウントを取得できませんでした(サーバーが公開 API を制限している可能性があります)");
  const out = []; let max = "";
  for (let i = 0; i < 4 && out.length < MAXP; i++) {
    const L = await getJson(`${o}/api/v1/accounts/${encodeURIComponent(a.id)}/statuses?limit=40&exclude_reblogs=true&exclude_replies=true${max ? "&max_id=" + max : ""}`);
    if (!Array.isArray(L) || !L.length) break;
    for (const s of L) if (!s.reblog && typeof s.content === "string") out.push(unhtml(s.content));
    if (L.length < 40) break; max = L[L.length - 1].id;
  }
  if (!out.length) throw new Fail("投稿を取得できませんでした");
  return many(u.href, "@" + m[1], out.slice(0, MAXP));
}
async function misskey(u) {
  const o = u.origin, path = u.pathname.replace(/\/$/, "");
  let m = path.match(/^\/notes\/([0-9a-z]+)$/i);
  if (m) {
    const n = await getJson(`${o}/api/notes/show`, { noteId: m[1] });
    if (!n || typeof n.text !== "string") throw new Fail("投稿を取得できませんでした");
    return one(u.href, n.user && n.user.username ? "@" + n.user.username : "", n.text);
  }
  m = path.match(/^\/@([^/@]+)$/);
  if (!m) throw new Fail("投稿(/notes/…)かプロフィール(/@ユーザー名)のURLを入れてください", 400);
  const usr = await getJson(`${o}/api/users/show`, { username: m[1], host: null });
  if (!usr || !usr.id) throw new Fail("アカウントを取得できませんでした");
  const out = []; let until = "";
  for (let i = 0; i < 4 && out.length < MAXP; i++) {
    const L = await getJson(`${o}/api/users/notes`, { userId: usr.id, limit: 100, withReplies: false, withRenotes: false, ...(until ? { untilId: until } : {}) });
    if (!Array.isArray(L) || !L.length) break;
    for (const n of L) if (typeof n.text === "string" && !n.replyId) out.push(n.text);
    if (L.length < 100) break; until = L[L.length - 1].id;
  }
  if (!out.length) throw new Fail("投稿を取得できませんでした");
  return many(u.href, "@" + m[1], out.slice(0, MAXP));
}
// MediaWiki: ページの EditURI から api.php を見つけ、action=parse で本文の HTML を取る
async function mediawiki(u, html) {
  const e = html.match(/<link[^>]+rel=["']EditURI["'][^>]+href=["']([^"']+)["']/i) || html.match(/<link[^>]+href=["']([^"']+api\.php[^"']*)["'][^>]+rel=["']EditURI["']/i);
  let api; try { api = new URL(e[1].replace(/&amp;/g, "&"), u); } catch { return null; }
  if (api.hostname !== u.hostname || api.protocol !== "https:") return null;
  const t = html.match(/"wgPageName"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!t) return null;
  const page = JSON.parse('"' + t[1] + '"');
  const j = await getJson(`${api.origin}${api.pathname}?action=parse&format=json&formatversion=2&prop=text|displaytitle&disableeditsection=1&disabletoc=1&redirects=1&page=${encodeURIComponent(page)}`);
  if (!j || !j.parse || typeof j.parse.text !== "string") return null;
  return { url: u.href, html: wrap(unhtml(j.parse.displaytitle || page.replace(/_/g, " ")), j.parse.text) };
}
async function fedi(u) {
  const sw = await software(u);
  if (MASTO.test(sw)) return mastodon(u);
  if (MISS.test(sw)) return misskey(u);
  return wordpress(u);
}

export async function handle(req) {
  const url = new URL(req.url);
  if (req.method !== "GET") return json({ error: "GETのみ" }, 405);
  let u;
  try { u = new URL(url.searchParams.get("url") || ""); } catch { return json({ error: "URLが不正です" }, 400); }
  const kind = kindOf(u);
  if (!kind) return json({ error: "https の URL を入れてください" }, 400);
  try {
    const H = { zenn, qiita, wp: wordpress, x: xpost, threads, bsky, fedi };
    const r = H[kind] ? await H[kind](u) : await page(u, false);
    return json(r);
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
    return json({ error: "取得に失敗しました" }, 502);
  }
}
