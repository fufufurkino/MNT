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
  const esc = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const first = (d, sels) => { for (const s of sels) { const e = d.querySelector(s); if (e && e.textContent.trim()) return e; } return null; };
  window.MNTExtract = function (url, html) {
    let host = ""; try { host = new URL(url).hostname.toLowerCase(); } catch (e) {}
    // 取得側がAPIから組み立てたもの(<article><h1>…)は、そのまま
    if (/^<article><h1>/.test(html)) return html;
    const d = new DOMParser().parseFromString(html, "text/html");
    const site = SITES.find((s) => s.host.test(host)) || (/data-brand="hatenablog"/.test(html) ? HATENA : /wp-content\/|wp-includes\//.test(html) ? WP : null);
    if (!site) return html;
    const body = first(d, site.body);
    if (!body) return html;
    body.querySelectorAll(JUNK).forEach((e) => e.remove());
    const t = first(d, site.title);
    const title = t ? t.textContent.trim() : "";
    return `<article><h1>${esc(title)}</h1>${body.innerHTML}</article>`;
  };
})();
