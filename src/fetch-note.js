// /api/fetch?url=... : 公開されている1本の文章のHTMLだけを中継する。
// 対応: note / Ameba ブログ / はてなブログ / Zenn / Qiita / WordPress(wordpress.com と、自分で立てたWordPress)。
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
// どのサイトか。note・Ameba・Zenn・Qiita 以外の公開サイトは、WordPress かどうかを中身で確かめる
const kindOf = (u) => {
  if (!publicHost(u)) return null;
  const h = u.hostname.toLowerCase();
  if (h === "note.com" || h.endsWith(".note.com")) return "note";
  if (h === "ameblo.jp" || h === "s.ameblo.jp") return "ameba";
  if (/(^|\.)(hatenablog\.(com|jp)|hateblo\.jp|hatenadiary\.(jp|com|org))$/.test(h)) return "hatena";
  if (h === "zenn.dev") return "zenn";
  if (h === "qiita.com") return "qiita";
  return "wp";
};

async function get(href, accept) {
  let cur = new URL(href);
  for (let i = 0; i < 4; i++) {
    let res;
    try { res = await fetch(cur.href, { redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "user-agent": UA, accept, "accept-language": "ja" } }); }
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
async function getJson(href) {
  try {
    const { res } = await get(href, "application/json");
    if (!res.ok || !/json/i.test(res.headers.get("content-type") || "")) return null;
    return JSON.parse(await text(res));
  } catch (e) { if (e instanceof Fail && /大きすぎ/.test(e.message)) throw e; return null; }
}

const hasBody = (html) => /<article[\s>]/i.test(html) || (html.match(/<p[\s>]/gi) || []).length >= 5;
const NOBODY = "本文がHTMLに含まれていません(JavaScriptで描画されるページの可能性)。ブラウザで開いて article 要素の outerHTML を貼ってください";

async function page(u, needWp) {
  const { res, url } = await get(u.href, "text/html");
  if (!res.ok) throw new Fail(`相手のサイトが ${res.status} を返しました`);
  if (!/text\/html/i.test(res.headers.get("content-type") || "")) throw new Fail("HTMLではありません");
  const html = await text(res);
  // 独自ドメインのはてなブログも、ここで受け付ける
  if (needWp && !/wp-content\/|wp-includes\/|<meta[^>]+name=["']generator["'][^>]+WordPress|data-brand="hatenablog"/i.test(html)) throw new Fail("対応しているのは note・Ameba・はてなブログ・Zenn・Qiita・WordPress の文章のURLです", 400);
  if (!hasBody(html)) throw new Fail(NOBODY, 422, { html: "" });
  return { url: url.href, html };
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
// WordPress: REST API(/wp-json)を先に試し、だめならページのHTML(WordPressと確かめられたときだけ)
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

export async function handle(req) {
  const url = new URL(req.url);
  if (req.method !== "GET") return json({ error: "GETのみ" }, 405);
  let u;
  try { u = new URL(url.searchParams.get("url") || ""); } catch { return json({ error: "URLが不正です" }, 400); }
  const kind = kindOf(u);
  if (!kind) return json({ error: "対応しているのは、https の note・Ameba・はてなブログ・Zenn・Qiita・WordPress の文章のURLです" }, 400);
  try {
    const r = kind === "zenn" ? await zenn(u) : kind === "qiita" ? await qiita(u) : kind === "wp" ? await wordpress(u) : await page(u, false);
    return json(r);
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
    return json({ error: "取得に失敗しました" }, 502);
  }
}
