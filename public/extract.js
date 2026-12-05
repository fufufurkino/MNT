// URLから取ったページのHTMLから、タイトルと本文の要素だけを切り出す。
// 見つからなければ、元のHTMLをそのまま返す(以降は core.js の本文の取り出しに任せる)。
(function () {
  const SITES = [
    { host: /(^|\.)note\.com$/, body: ["#note-body", '[data-name="body"]'], title: ["#note-article h1", "h1"] },
    { host: /^(s\.)?ameblo\.jp$/, body: ["#entryBody", '[data-uranus-component="entryBody"]'], title: ['[data-uranus-component="entryTitle"]', ".skin-entryTitle", "h1"] },
    { host: /^zenn\.dev$/, body: [".znc"], title: ["h1"] },
    { host: /^qiita\.com$/, body: ["#personal-public-article-body", ".it-MdContent"], title: ["h1"] },
    { host: /(^|\.)(hatenablog\.(com|jp)|hateblo\.jp|hatenadiary\.(jp|com|org))$/, body: [".entry-content"], title: [".entry-title", "h1"] },
  ];
  // 独自ドメインのはてなブログ
  const HATENA = { body: [".entry-content"], title: [".entry-title", "h1"] };
  const WP = { body: [".entry-content", ".wp-block-post-content", ".post-content", ".article-body", ".single-content"], title: ["h1.entry-title", "h1.wp-block-post-title", ".entry-title", "h1"] };
  // 本文の中に差し込まれる、共有・関連記事・広告などの部品
  const JUNK = "script,style,noscript,template,.sharedaddy,.sd-sharing,.jp-relatedposts,#jp-post-flair,.wpcnt,.wp-block-jetpack-sharing-buttons,.wp-block-jetpack-related-posts,.yarpp-related,.addtoany_share_save_container,.a2a_kit,.wp-block-buttons.share,.sns-share,.share-buttons,.ez-toc-container-direction,.adsbygoogle,ins.adsbygoogle,.table-of-contents,.hatena-star-container,.social-buttons,.customized-footer,.entry-footer,.hatena-module,.c-share-buttons";
  const MWJUNK = "sup.reference,.reference,.mw-references-wrap,ol.references,.reflist,.navbox,.vertical-navbox,.infobox,.sidebar,.toc,#toc,.thumb,figure,table,.hatnote,.ambox,.mw-editsection,.noprint,.metadata,.mw-empty-elt,style,.mw-kartographer-maplink,.gallery";
  const esc = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const first = (d, sels) => { for (const s of sels) { const e = d.querySelector(s); if (e && e.textContent.trim()) return e; } return null; };
  // その他のサイト: article・main があればそれを、なければ <p> の文字が一番多く集まる要素を本文とする(メニュー・フッター・コメントなどは除く)
  const GJUNK = "nav,header,footer,aside,form,button,[role=navigation],[role=banner],[role=contentinfo],[role=complementary],#comments,.comments,.comment,.comment-list,.sidebar,.breadcrumb,.breadcrumbs,.share,.related,.ad,.ads,.advertisement";
  function generic(d) {
    d.querySelectorAll(JUNK + "," + GJUNK).forEach((e) => e.remove());
    const cand = [...d.querySelectorAll("article,main,[role=main]")].filter((e) => e.textContent.trim().length > 100);
    if (cand.length) return cand.sort((a, b) => b.textContent.length - a.textContent.length)[0];
    const score = new Map();
    d.querySelectorAll("p").forEach((p) => { const n = p.textContent.trim().length; if (n < 20 || !p.parentElement) return; score.set(p.parentElement, (score.get(p.parentElement) || 0) + n); });
    let best = null, bs = 0; for (const [e, n] of score) if (n > bs) { best = e; bs = n; }
    return bs >= 100 ? best : null;
  }
  window.MNTExtract = function (url, html) {
    let host = ""; try { host = new URL(url).hostname.toLowerCase(); } catch (e) {}
    // 取得側がAPIから組み立てたもの(<article><h1>…)は、そのまま。MediaWiki は脚注・表・目次などを除く
    if (/^<article><h1>/.test(html)) {
      if (!/mw-parser-output/.test(html)) return html;
      const d = new DOMParser().parseFromString(html, "text/html");
      d.querySelectorAll(JUNK + "," + MWJUNK).forEach((e) => e.remove());
      return d.body.innerHTML;
    }
    const d = new DOMParser().parseFromString(html, "text/html");
    const site = SITES.find((s) => s.host.test(host)) || (/data-brand="hatenablog"/.test(html) ? HATENA : /wp-content\/|wp-includes\//.test(html) ? WP : null);
    const t = first(d, site ? site.title : ["h1"]) || d.querySelector('meta[property="og:title"]');
    const title = t ? (t.tagName === "META" ? t.getAttribute("content") || "" : t.textContent).trim() : (d.title || "").trim();
    const body = site ? first(d, site.body) : generic(d);
    if (!body) return html;
    body.querySelectorAll(JUNK).forEach((e) => e.remove());
    if (!site) { const h = body.querySelector("h1"); if (h && h.textContent.trim() === title) h.remove(); }
    return `<article><h1>${esc(title)}</h1>${body.innerHTML}</article>`;
  };
})();
