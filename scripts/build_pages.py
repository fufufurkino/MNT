# docs/ の文書を、サイトで読めるページ(public/*.html)にする。
# 実行: python3 scripts/build_pages.py(Python の markdown パッケージが必要)
import os, re, html, markdown

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
PAGES = [  # (docs のファイル, 出力, タイトル)
    ("analysis.md", "analysis.html", "分析項目"),
    ("guide.md", "guide.html", "結果の解釈"),
    ("calibration.md", "calibration.html", "校正"),
    ("modern-corpus.md", "modern-corpus.html", "現代文コーパス"),
    ("method.md", "method.html", "計算式"),
]
LINK = {src: out for src, out, _ in PAGES}

CSS = """body{font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;max-width:54rem;margin:1.5rem auto;padding:0 1rem;line-height:1.75;color:#1d1d1f}
h1{font-size:1.6rem;margin-top:.5rem}h2{font-size:1.3rem;margin-top:2.2rem;border-bottom:1px solid #ddd;padding-bottom:.2rem}h3{font-size:1.08rem;margin-top:1.6rem}
table{border-collapse:collapse;margin:.8rem 0;font-size:.9rem;display:block;overflow-x:auto}th,td{border:1px solid #ddd;padding:.3rem .55rem;vertical-align:top;text-align:left}th{background:#f5f5f7}td:first-child,th:first-child{min-width:5.5em}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.85em;background:#f5f5f7;padding:.05rem .25rem;border-radius:3px;word-break:break-all}
pre{background:#f5f5f7;padding:.8rem;overflow-x:auto;border-radius:4px}pre code{background:none;padding:0}
a{color:#0a58ca}nav{font-size:.9rem;margin-bottom:1rem}nav a{margin-right:.9rem}
@media (prefers-color-scheme:dark){body{background:#111;color:#e6e6e6}th{background:#222}code,pre{background:#222}th,td{border-color:#444}h2{border-color:#444}a{color:#7ab0ff}}"""


def fix_links(t):
    # 文書どうしのリンク(xxx.md)を、対応するページ(xxx.html)に置き換える
    def rep(m):
        name = os.path.basename(m.group(1))
        return f"]({LINK[name]})" if name in LINK else m.group(0)
    return re.sub(r"\]\(([^)#]+\.md)\)", rep, t)


def build():
    nav = '<nav><a href="./">← MNT に戻る</a>' + "".join(f'<a href="{o}">{html.escape(t)}</a>' for _, o, t in PAGES) + "</nav>"
    for src, out, title in PAGES:
        t = GUIDE if src == "guide.md" else open(os.path.join(ROOT, "docs", src), encoding="utf-8").read()
        body = markdown.markdown(fix_links(t), extensions=["tables", "fenced_code"])
        page = (f'<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                f"<title>{html.escape(title)} — MNT</title><style>{CSS}</style></head><body>{nav}{body}</body></html>\n")
        open(os.path.join(ROOT, "public", out), "w", encoding="utf-8").write(page)
        print("public/" + out)


GH = "https://github.com/fufufurkino/MNT/blob/main/docs/"


def guide():
    # 結果に添える説明: docs/guide.md に、分析項目の第4節〜9.5節を付録 A として続ける
    a = open(os.path.join(ROOT, "docs", "analysis.md"), encoding="utf-8").read()
    a = a[a.index("\n## 4. "):a.index("\n### 9.7 ")].strip()
    inner = lambda n: 4 <= int(n) <= 9
    a = re.sub(r"^(#{2,3}) (\d+)", r"\1 A\2", a, flags=re.M)
    a = re.sub(r"\((\d+)(\.\d+[a-z]?)\)", lambda m: f"(A{m[1]}{m[2]})" if inner(m[1]) else f"(分析項目 {m[1]}{m[2]})", a)
    a = re.sub(r"(?<![\d.A])(\d+)(\.\d+[a-z]?) の", lambda m: f"A{m[1]}{m[2]} の" if inner(m[1]) else m[0], a)
    a = re.sub(r"第(\d+)節", lambda m: f"第A{m[1]}節" if inner(m[1]) else f"分析項目の第{m[1]}節", a)
    a = re.sub(r"\]\(([\w-]+\.md)\)", lambda m: f"]({GH}{m[1]})", a)
    g = open(os.path.join(ROOT, "docs", "guide.md"), encoding="utf-8").read().rstrip()
    t = g + "\n\n# 付録 A 項目と計算の定義\n\n" + a + "\n"
    open(os.path.join(ROOT, "public", "guide.md"), "w", encoding="utf-8").write(t)
    print("public/guide.md")
    return t


if __name__ == "__main__":
    GUIDE = guide()
    build()
