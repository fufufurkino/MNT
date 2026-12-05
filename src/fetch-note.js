// /api/fetch?url=... : 公開されている文章を中継する。
// 対応: note / Ameba ブログ / はてなブログ / Zenn / Qiita / WordPress(wordpress.com と、自分で立てたWordPress)の記事、
// X・Threads の投稿、Bluesky・Mastodon・Misskey の投稿とプロフィール(プロフィールは本人の最新の投稿。返信・再投稿を除く)。
// ブログのプロフィール・トップ(note・Ameba・RSS/Atom のあるブログ)は、最新の記事の URL の一覧を返す。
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
  if (h === "anond.hatelabo.jp" || /^(ncode|novel18)\.syosetu\.com$/.test(h) || h === "kakuyomu.jp" || h === "syosetu.org" || h === "dic.nicovideo.jp" || h === "dic.pixiv.net" || /^(www\.)?(alphapolis\.co\.jp|estar\.jp|novelup\.plus)$/.test(h) || h === "uranai.nosv.org") return "html";
  if (h === "www.pixiv.net" || h === "pixiv.net") return "pixiv";
  if (h === "news.google.com") return "gnews";
  if (h === "news.yahoo.co.jp") return "yahoo";
  if (h === "news.line.me" || h === "gunosy.com") return "html";
  if (h === "www.msn.com") return "msn";
  if (h === "filmarks.com" || h === "bookmeter.com" || h === "eiga.com") return "review";
  if (/(^|\.)smartnews\.com$/.test(h)) return "canon";
  if (/^\/(@[^/]+(\/\d+)?|notes\/[0-9a-z]+|users\/[^/]+(\/statuses\/\d+)?)\/?$/i.test(u.pathname)) return "fedi";
  return "wp";
};

async function get(href, accept, body) {
  let cur = new URL(href);
  for (let i = 0; i < 4; i++) {
    let res;
    const init = { redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "user-agent": UA, accept, "accept-language": "ja" } };
    // 文字列はフォームの形(Google ニュース)、それ以外は JSON で送る
    if (body) { init.method = "POST"; init.headers["content-type"] = typeof body === "string" ? "application/x-www-form-urlencoded;charset=UTF-8" : "application/json"; init.body = typeof body === "string" ? body : JSON.stringify(body); }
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
  // 文字コードは Content-Type、なければ HTML の meta charset から決める(EUC-JP・Shift_JIS のページのため)
  const head = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(4096, buf.byteLength)));
  const cs = ((res.headers.get("content-type") || "").match(/charset=["']?([\w-]+)/i) || head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  try { return new TextDecoder(cs || "utf-8").decode(buf); } catch { return new TextDecoder("utf-8").decode(buf); }
}
async function getJson(href, body) {
  try {
    const { res } = await get(href, "application/json", body);
    if (!res.ok || !/json/i.test(res.headers.get("content-type") || "")) return null;
    return JSON.parse(await text(res));
  } catch (e) { if (e instanceof Fail && /大きすぎ/.test(e.message)) throw e; return null; }
}

const hasBody = (html) => /<article[\s>]|"articleBody"|id=["'](wikibody|body|page-body|dokuwiki__content)["']/i.test(html) || (html.match(/<p[\s>]/gi) || []).length >= 5;
const NOBODY = "本文がHTMLに含まれていません(JavaScriptで描画されるページの可能性)。ブラウザで開いて article 要素の outerHTML を貼ってください";

async function page(u, gen) {
  const { res, url } = await get(u.href, "text/html");
  if (!res.ok) throw new Fail(`相手のサイトが ${res.status} を返しました`);
  if (!/text\/html/i.test(res.headers.get("content-type") || "")) throw new Fail("HTMLではありません");
  const html = await text(res);
  if (gen && /<meta[^>]+name=["']generator["'][^>]+MediaWiki/i.test(html)) { const r = await mediawiki(url, html); if (r) return r; }
  if (gen && /growi/i.test(html)) { const r = await growi(url); if (r) return r; }
  // 独自ドメインのはてなブログも、ここで受け付ける
  if (!hasBody(html)) throw new Fail(NOBODY, 422, { html: "" });
  // 本文の切り出しに要らないもの(スクリプト・スタイル・埋め込みなど)は返さない
  // 構造化データ(application/ld+json)は、ニュースサイトなどの本文(articleBody)のために残す
  return { url: url.href, html: html.replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script\s*>/gi, "").replace(/<(style|noscript|template|svg|iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "") };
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
// pixiv 小説: /novel/show.php?id=<ID>。本文は API(/ajax/novel/<ID>)から得て、pixiv の記法(改ページ・ルビ・章・リンク・画像)を直す
async function pixiv(u) {
  const id = u.pathname === "/novel/show.php" && (u.searchParams.get("id") || "").match(/^\d+$/);
  if (!id) throw new Fail("pixiv は、小説のURL(pixiv.net/novel/show.php?id=…)を入れてください", 400);
  const j = await getJson(`https://www.pixiv.net/ajax/novel/${id[0]}`);
  const b = j && !j.error && j.body;
  if (!b || typeof b.content !== "string") throw new Fail("pixiv の小説を取得できませんでした(公開範囲や年齢制限の可能性があります)");
  const text = b.content.replace(/\[newpage\]/g, "\n").replace(/\[\[rb:\s*([^>\]]+?)\s*>[^\]]*\]\]/g, "$1").replace(/\[chapter:\s*([^\]]*)\]/g, "$1").replace(/\[\[jumpuri:\s*([^>\]]+?)\s*>[^\]]*\]\]/g, "$1").replace(/\[(pixivimage|uploadedimage|jump):[^\]]*\]/g, "");
  return { url: u.href, text, fmt: "plain", title: b.title || "" };
}
// GROWI: 本文は画面で描画されるため、API(/_api/v3/page)から Markdown を得る。公開されている wiki だけ
async function growi(u) {
  const id = u.pathname.match(/^\/([0-9a-f]{24})\/?$/);
  const j = await getJson(`${u.origin}/_api/v3/page?${id ? "pageId=" + id[1] : "path=" + encodeURIComponent(decodeURIComponent(u.pathname))}`);
  const p = j && j.page, body = p && p.revision && p.revision.body;
  if (typeof body !== "string" || !body.trim()) return null;
  return { url: u.href, text: body, fmt: "md", title: String(p.path || "").split("/").filter(Boolean).pop() || "" };
}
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

// ---- ブログの記事一覧: プロフィールやトップの URL には、最新の記事の URL だけを返す(本文はブラウザが1本ずつ取る) ----
const MAXL = 20;
const NOTE_RES = /^(n|m|hashtag|search|notifications|settings|login|signup|info|sitesettings|topic|topics|contests|premium|pro|api|membership|magazines?|interests|recommend|explore|categories|terms|privacy)$/i;
const href = (t) => ((t.match(/href=["']([^"']+)["']/i) || [])[1] || "").replace(/&amp;/g, "&");
function listOf(u, kind) {
  const s = u.pathname.split("/").filter(Boolean);
  if (kind === "note" && u.hostname === "note.com" && s.length === 1 && /^[\w-]+$/.test(s[0]) && !NOTE_RES.test(s[0])) return () => noteList(u, s[0]);
  if (kind === "ameba" && /^[\w-]+$/.test(s[0] || "") && (s.length === 1 || (s.length === 2 && /^entrylist(-\d+)?\.html$/.test(s[1])))) return () => amebaList(u, s[0]);
  if ((kind === "wp" || kind === "hatena") && !u.search && (!s.length || (u.hostname === "plaza.rakuten.co.jp" && s.length === 1))) return () => feedList(u);
  return null;
}
// note: 作者の記事の一覧(API)
async function noteList(u, id) {
  const links = []; let title = "";
  for (let p = 1; p <= 5 && links.length < MAXL; p++) {
    const d = (await getJson(`https://note.com/api/v2/creators/${id}/contents?kind=note&page=${p}`) || {}).data;
    if (!d || !Array.isArray(d.contents) || !d.contents.length) break;
    for (const c of d.contents) { if (c && /^n\w+$/.test(c.key || "")) links.push(`https://note.com/${id}/n/${c.key}`); if (!title && c && c.user) title = c.user.nickname || ""; }
    if (d.isLastPage) break;
  }
  if (!links.length) throw new Fail("記事が見つかりません", 422);
  return { url: u.href, title: title || id, links: [...new Set(links)].slice(0, MAXL) };
}
// Ameba: 記事一覧のページ(entrylist.html、entrylist-2.html)
async function amebaList(u, id) {
  const links = [], re = new RegExp(`(?:https://ameblo\\.jp)?/${id.replace(/-/g, "\\-")}/entry-(\\d+)\\.html`, "g");
  for (let p = 1; p <= 2 && links.length < MAXL; p++) {
    const { res } = await get(`https://ameblo.jp/${id}/entrylist${p > 1 ? "-" + p : ""}.html`, "text/html");
    if (!res.ok) break;
    const h = await text(res), n0 = links.length; let m;
    while ((m = re.exec(h))) { const l = `https://ameblo.jp/${id}/entry-${m[1]}.html`; if (!links.includes(l)) links.push(l); }
    if (links.length === n0) break;
  }
  if (!links.length) throw new Fail("記事が見つかりません", 422);
  return { url: u.href, title: id, links: links.slice(0, MAXL) };
}
// そのほかのブログ: トップのページが示す RSS・Atom の記事。フィードがなければ null(ふつうのページとして扱う)
async function feedList(u) {
  const { res, url } = await get(u.href, "text/html");
  if (!res.ok || !/text\/html/i.test(res.headers.get("content-type") || "")) return null;
  const tag = ((await text(res)).match(/<link\b[^>]*>/gi) || []).find((t) => /rel=["']?alternate/i.test(t) && /type=["']?application\/(rss|atom)\+xml/i.test(t));
  let feed; try { feed = new URL(href(tag || ""), url); } catch { return null; }
  if (!tag || !kindOf(feed)) return null;
  const r = await get(feed.href, "application/rss+xml, application/atom+xml, application/xml, text/xml");
  if (!r.res.ok) return null;
  const x = await text(r.res), links = [];
  for (const it of x.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || []) {
    let l = (it.match(/<link>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/i) || [])[1];
    if (!l) { const a = (it.match(/<link\b[^>]*>/gi) || []).find((t) => !/rel=/i.test(t) || /rel=["']alternate["']/i.test(t)); l = a && href(a); }
    try { const v = new URL(String(l || "").replace(/&amp;/g, "&"), r.url); if (v.hostname === url.hostname && v.pathname !== "/" && kindOf(v)) links.push(v.href); } catch {}
  }
  if (!links.length) return null;
  const title = unhtml(((x.match(/<title\b[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || "").trim());
  return { url: url.href, title, links: [...new Set(links)].slice(0, MAXL) };
}

const route = async (u, kind) => {
  const L = listOf(u, kind);
  if (L) { const r = await L(); if (r) return r; }
  const H = { zenn, qiita, wp: wordpress, x: xpost, threads, bsky, fedi, pixiv, gnews, yahoo, msn, canon, review };
  return H[kind] ? H[kind](u) : page(u, false);
};
// クラス名 cls を持つ要素の中身(同じ名前の入れ子も数える)をすべて返す
function byClass(html, cls) {
  const out = [], open = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\bclass=["'][^"']*(?<![\\w-])${cls}(?![\\w-])[^"']*["'][^>]*>`, "gi");
  let m;
  while ((m = open.exec(html))) {
    const tag = m[1].toLowerCase(), re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    re.lastIndex = open.lastIndex; let depth = 1, t;
    while (depth && (t = re.exec(html))) depth += t[1] ? -1 : 1;
    if (depth) break;
    out.push(html.slice(open.lastIndex, t.index)); open.lastIndex = re.lastIndex;
  }
  return out;
}
// レビュー: Filmarks(/users/<ID>、/users/<ID>/marks/dramas・animes)、読書メーター(/users/<ID>/reviews)、
// 映画.com(/user/<ID>/)は、ページを進めながら最新のレビューを100件まで集める。1件のレビューのページは、その1件
const REVIEW = {
  "filmarks.com": { cls: ["p-mark__review", "c-content-card__review"], list: /^\/users\/[^/]+(\/marks\/(dramas|animes))?\/?$/, name: "Filmarks" },
  "bookmeter.com": { cls: ["frame__content__text"], list: /^\/users\/\d+\/reviews\/?$/, name: "読書メーター" },
  "eiga.com": { cls: ["txt-block"], list: /^\/user\/\d+\/?/, name: "映画.com", next: true },
};
// 次のページ: rel="next" のリンク
const nextOf = (html, base) => { const m = html.match(/<(?:link|a)\b[^>]*rel=["']next["'][^>]*>/i), h = m && m[0].match(/href=["']([^"']+)["']/i); try { return h ? new URL(h[1].replace(/&amp;/g, "&"), base) : null; } catch { return null; } };
async function review(u) {
  const R = REVIEW[u.hostname], cls = R.cls, list = R.list.test(u.pathname);
  const out = [], seen = new Set();
  let q = new URL(u.href);
  for (let p = 1; q && p <= (list ? 10 : 1) && out.length < MAXP; p++) {
    const { res } = await get(q.href, "text/html");
    if (!res.ok) break;
    const html = await text(res), n = out.length;
    if (R.next) { const nx = nextOf(html, q); q = nx && nx.hostname === u.hostname ? nx : null; } else { q = new URL(u.href); q.searchParams.set("page", p + 1); }
    for (const c of cls) for (let h of byClass(html, c)) {
      for (const b of byClass(h, "toggle-btn")) h = h.replace(b, ""); // 映画.com のネタバレの開閉ボタン
      const t = unhtml(h).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(); if (t.length >= 5 && !seen.has(t)) { seen.add(t); out.push(t); } }
    if (out.length === n) break;
  }
  if (!out.length) throw new Fail("レビューを取得できませんでした", 422);
  if (!list) return { url: u.href, html: wrap("", out[0].split("\n").map((l) => `<p>${esc(l)}</p>`).join("")) };
  return { url: u.href, title: R.name + "のレビュー", posts: out.slice(0, MAXP) };
}
// MSN: 記事(…/ar-<ID>)の本文は画面で描画されるため、API(assets.msn.com/content/view/v1/<言語>/<ID>)から得る
async function msn(u) {
  const m = u.pathname.match(/^\/([a-z]{2}-[a-z]{2})\/.*\/ar-([A-Za-z0-9]+)/i);
  if (!m) return page(u, false);
  const j = await getJson(`https://assets.msn.com/content/view/v1/${m[1].toLowerCase()}/${m[2]}`);
  if (!j || typeof j.body !== "string" || !j.body.trim()) throw new Fail("MSN の記事を取得できませんでした");
  return { url: u.href, html: wrap(j.title || "", j.body) };
}
// SmartNews など: 中継のページは、canonical・og:url が別のサイトを指していれば、そちらを取得する
async function canon(u) {
  const { res, url } = await get(u.href, "text/html");
  const html = res.ok ? await text(res) : "";
  const m = html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) || html.match(/<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i);
  let n = null; try { n = m && new URL(m[1].replace(/&amp;/g, "&"), url); } catch {}
  const k = n && n.hostname !== url.hostname && kindOf(n);
  if (k && k !== "canon") return route(n, k);
  return page(u, false);
}
// Google ニュース: 記事の URL(/articles/<ID>、/rss/articles/<ID>、/read/<ID>)を元の記事の URL に直してから取得する
async function gnews(u) {
  const id = u.pathname.match(/^\/(?:rss\/)?(?:articles|read)\/([\w-]+)/);
  if (!id) throw new Fail("Google ニュースは、記事のURLを入れてください", 400);
  const { res } = await get(`https://news.google.com/rss/articles/${id[1]}`, "text/html");
  const html = res.ok ? await text(res) : "";
  const sg = html.match(/data-n-a-sg="([^"]+)"/), ts = html.match(/data-n-a-ts="([^"]+)"/);
  let to = null;
  if (sg && ts) {
    const req = [[["Fbv4je", `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id[1]}",${ts[1]},"${sg[1]}"]`]]];
    try {
      const r = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", "*/*", "f.req=" + encodeURIComponent(JSON.stringify(req)));
      to = JSON.parse(JSON.parse((await text(r.res)).split("\n\n")[1])[0][2])[1];
    } catch {}
  }
  let n; try { n = new URL(to); } catch { throw new Fail("Google ニュースの記事の元のURLを得られませんでした"); }
  const k = kindOf(n);
  if (!k || k === "gnews") throw new Fail("Google ニュースの記事の元のURLを得られませんでした");
  return route(n, k);
}
// Yahoo!ニュース: ユーザーのページ(/users/<ID>)は、ページに埋め込まれた状態(__PRELOADED_STATE__)から
// そのユーザーのコメントを、ページを進めながら100件まで集める。ピックアップ(/pickup/<ID>)は記事(/articles/<ID>)に移る
const preloaded = (html) => { const m = html.match(/window\.__PRELOADED_STATE__\s*=\s*(\{[\s\S]*?\})\s*<\/script>/); try { return m ? JSON.parse(m[1]) : null; } catch { return null; } };
function comments(o, out, seen) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { o.forEach((x) => comments(x, out, seen)); return; }
  if (o.commentId && typeof o.text === "string" && !seen.has(o.commentId)) { seen.add(o.commentId); out.push(o.text); }
  for (const k in o) if (k !== "reply") comments(o[k], out, seen);
}
async function yahoo(u) {
  const user = u.pathname.match(/^\/users\/([\w-]+)\/?$/);
  if (user) {
    const out = [], seen = new Set();
    for (let p = 1; p <= 10 && out.length < MAXP; p++) {
      const { res } = await get(`https://news.yahoo.co.jp/users/${user[1]}${p > 1 ? "?page=" + p : ""}`, "text/html");
      const st = res.ok ? preloaded(await text(res)) : null, n = out.length;
      comments(st, out, seen);
      if (out.length === n) break;
    }
    if (!out.length) throw new Fail("Yahoo!ニュースのコメントを取得できませんでした");
    return many(u.href, "Yahoo!ニュースのコメント", out.slice(0, MAXP));
  }
  if (!/^\/pickup\//.test(u.pathname)) return page(u, false);
  const { res } = await get(u.href, "text/html");
  const m = res.ok && (await text(res)).match(/https:\/\/news\.yahoo\.co\.jp\/articles\/[0-9a-f]+/);
  if (!m) throw new Fail("Yahoo!ニュースの記事を見つけられませんでした");
  return page(new URL(m[0]), false);
}
export async function handle(req) {
  const url = new URL(req.url);
  if (req.method !== "GET") return json({ error: "GETのみ" }, 405);
  let u;
  try { u = new URL(url.searchParams.get("url") || ""); } catch { return json({ error: "URLが不正です" }, 400); }
  const kind = kindOf(u);
  if (!kind) return json({ error: "https の URL を入れてください" }, 400);
  try {
    return json(await route(u, kind));
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
    return json({ error: "取得に失敗しました" }, 502);
  }
}
