# public/calib.js(同一筆者の確率の式と信頼度)を作る。
# 実行: python3 tests/blog/build_calib.py <作成日>(先に fit_lr.js で lr_summary.json を、fit_short.js で lrs_summary.json を作る)
import os, sys, json
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..", "..")
S = json.load(open(os.path.join(HERE, "lr_summary.json"), encoding="utf-8"))
T = json.load(open(os.path.join(HERE, "lrs_summary.json"), encoding="utf-8"))
out = {"meta": {"source": "ABEJA CC-JA(ppi_filtered)のブログ。1つのブログを1人の書き手とし、別の書き手は話題の近いブログから選ぶ。2000ブログ・32000組", "tokenizer": "Sudachi + SudachiDict small 20260723(A単位)",
                "built": sys.argv[1] if len(sys.argv) > 1 else "", "pairs": S["n"]["dev"] + S["n"]["test"], "pairsShort": T["n"]["dev"] + T["n"]["test"], "features": S["features"]},
       "lr": {"w": [round(v, 6) for v in S["w_all"]], "cap": round(S["cap"], 6)},
       "rel": [{"max": r["max"], "acc": r["acc"]} for r in S["信頼度"]],
       "lrS": {"w": [round(v, 6) for v in T["w_all"]], "cap": round(T["cap"], 6)},
       "relS": [{"max": r["max"], "acc": r["acc"]} for r in T["信頼度"]]}
open(os.path.join(ROOT, "public", "calib.js"), "w", encoding="utf-8").write("window.CALIB=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
print("public/calib.js")
