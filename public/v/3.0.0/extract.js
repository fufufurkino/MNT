// URLから取ったページのHTMLから、タイトルと本文の要素だけを切り出す。
// 見つからなければ、元のHTMLをそのまま返す(以降は core.js の本文の取り出しに任せる)。
(function () {
  const SITES = [
    { host: /(^|\.)note\.com$/, body: ["#note-body", '[data-name="body"]'], title: ["#note-article h1", "h1"] },
    { host: /^(s\.)?ameblo\.jp$/, body: ["#entryBody", '[data-uranus-component="entryBody"]'], title: ['[data-uranus-component="entryTitle"]', ".skin-entryTitle", "h1"] },
    { host: /^zenn\.dev$/, body: [".znc"], title: ["h1"] },
    { host: /^qiita\.com$/, body: ["#personal-public-article-body", ".it-MdContent"], title: ["h1"] },
    { host: /(^|\.)(hatenablog\.(com|jp)|hateblo\.jp|hatenadiary\.(jp|com|org))$/, body: [".entry-content"], title: [".entry-title", "h1"] },
    { host: /(^|\.)(livedoor\.(jp|blog|biz)|blog\.jp|doorblog\.jp|ldblog\.jp)$/, body: [".article-body-inner", ".article-body", "#article-contents"], title: [".article-title"] },
    { host: /(^|\.)blog\d*\.fc2\.com$|\.fc2\.blog$/, body: [".entry_body", ".entry-body", ".entry_text"], title: [".entry_header", ".entry-title"] },
    { host: /(^|\.)(seesaa\.net|sblo\.jp)$/, body: [".article-body", ".blogbody", ".text"], title: [".article-title"] },
    { host: /\.blogspot\.com$/, body: [".post-body", ".entry-content"], title: [".post-title", "h1"] },
    { host: /^anond\.hatelabo\.jp$/, body: [".section"], title: [".section h3"], junk: "h3,.sectionfooter,.share-button,.afc" },
    { host: /^(ncode|novel18)\.syosetu\.com$/, body: [".p-novel__body .js-novel-text:not(.p-novel__text--preface):not(.p-novel__text--afterword)", "#novel_honbun"], title: [".p-novel__title", ".novel_subtitle"] },
    { host: /^kakuyomu\.jp$/, body: [".widget-episodeBody"], title: [".widget-episodeTitle"] },
    { host: /^syosetu\.org$/, body: ["#honbun"], title: ["#maind .ss > span[style*='120%']"] },
    { host: /^(www\.)?alphapolis\.co\.jp$/, body: [".p-novel-episode__body", ".js-novel-body", "#novelBody", ".novel-body"], title: [".p-novel-episode__episode-title", ".episode-title"] },
    { host: /^(www\.)?estar\.jp$/, body: [".content[lang='ja']"], title: ["h1"] },
    { host: /^(www\.)?novelup\.plus$/, body: [".content"], title: [".episode_title h1"] },
    { host: /^news\.yahoo\.co\.jp$/, body: [".article_body", "[data-ual-view-type='detail']"], title: [], tstrip: /\s*[-|]\s*Yahoo!ニュース$/ },
    { host: /^dic\.nicovideo\.jp$/, body: ["#article", ".article"], title: ["h1"], tstrip: /\s*(単語|動画|商品|生放送|ユーザー|コミュニティ|チャンネル|イベント)$/ },
    { host: /^dic\.pixiv\.net$/, body: ["#article-body", "article"], title: ["h1"] },
    { host: /(^|\.)atwiki\.jp$/, body: ["#wikibody"], title: [], wiki: 1 },
    { host: /^seesaawiki\.jp$/, body: ["#page-body .user-area", ".user-area"], title: ["div.title"], wiki: 1 },
    { host: /^wikiwiki\.jp$/, body: ["#content", "#body"], title: ["#title h1.title", "h1.title", "h1"], wiki: 1 },
  ];
  // Blogger(独自ドメイン)、DokuWiki
  const BLOGGER = { body: [".post-body", ".entry-content"], title: [".post-title", "h1"] };
  const DOKU = { body: ["#dokuwiki__content .page", ".dokuwiki .page"], title: [".page h1"], wiki: 1 };
  // PukiWiki(独自ドメイン)
  const PUKI = { body: ["#body"], title: ["h1.title", "h1"], wiki: 1 };
  // wiki の見出しの記号(†)、目次、ページ内の移動リンク
  const WIKIJUNK = "a.anchor_super,.contents,.jumpmenu,#dw__toc,.secedit";
  // 独自ドメインのはてなブログ
  const HATENA = { body: [".entry-content"], title: [".entry-title", "h1"] };
  const WP = { body: [".entry-content", ".wp-block-post-content", ".post-content", ".article-body", ".single-content"], title: ["h1.entry-title", "h1.wp-block-post-title", ".entry-title", "h1"] };
  // 本文の中に差し込まれる、共有・関連記事・広告などの部品
  const JUNK = "script,style,noscript,template,.article-footer,#article-options,.entry_footer,.fc2_footer,.entry_state,.fc2button-clap,.relate_dl,.post-footer,.article-info,.sharedaddy,.sd-sharing,.jp-relatedposts,#jp-post-flair,.wpcnt,.wp-block-jetpack-sharing-buttons,.wp-block-jetpack-related-posts,.yarpp-related,.addtoany_share_save_container,.a2a_kit,.wp-block-buttons.share,.sns-share,.share-buttons,.ez-toc-container-direction,.adsbygoogle,ins.adsbygoogle,.table-of-contents,.hatena-star-container,.social-buttons,.customized-footer,.entry-footer,.hatena-module,.c-share-buttons";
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
  // 構造化データ(application/ld+json)の articleBody のうち最も長いもの
  function ldBody(d) {
    let best = "";
    const walk = (o) => { if (!o || typeof o !== "object") return; if (Array.isArray(o)) return o.forEach(walk); if (typeof o.articleBody === "string" && o.articleBody.length > best.length) best = o.articleBody; for (const k in o) if (k !== "articleBody") walk(o[k]); };
    d.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { walk(JSON.parse(s.textContent)); } catch (e) {} });
    return best.trim();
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
    const found = SITES.find((s) => s.host.test(host)) || (/data-brand="hatenablog"/.test(html) ? HATENA : /wp-content\/|wp-includes\//.test(html) ? WP : /PukiWiki/i.test(html) && /id=["']body["']/.test(html) ? PUKI : /<meta[^>]+(content=["']blogger["'][^>]+name=["']generator|name=["']generator["'][^>]+content=["']blogger)/i.test(html) ? BLOGGER : /<meta[^>]+name=["']generator["'][^>]+content=["']DokuWiki/i.test(html) ? DOKU : null);
    // サイトの要素が見つからなければ、その他のサイトと同じ方法で探す
    const sb = found && first(d, found.body), site = sb ? found : null;
    const t = first(d, site ? site.title : ["h1"]) || d.querySelector('meta[property="og:title"]');
    // はてな匿名ダイアリーの見出しの先頭の「■」は除く
    const title = (t ? (t.tagName === "META" ? t.getAttribute("content") || "" : t.textContent).trim() : (d.title || "").trim()).replace(/^■\s*/, "").replace((site && site.tstrip) || /$^/, "");
    const ld = sb ? "" : ldBody(d);
    let body = sb || generic(d);
    // その他のサイトでは、構造化データの本文が切り出した本文より長ければ、そちらを使う(ニュースサイトなど)
    if (ld && ld.length > (body ? body.textContent.trim().length : 0)) { body = d.createElement("div"); for (const t of ld.split(/\n+/)) if (t.trim()) body.appendChild(d.createElement("p")).textContent = t.trim(); }
    if (!body) return html;
    body.querySelectorAll(JUNK + (site && site.wiki ? "," + WIKIJUNK : "") + (site && site.junk ? "," + site.junk : "")).forEach((e) => e.remove());
    { const h = body.querySelector("h1"); if (h && h.textContent.trim() === title) h.remove(); }
    return `<article><h1>${esc(title)}</h1>${body.innerHTML}</article>`;
  };
})();
