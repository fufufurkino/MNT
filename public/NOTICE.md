# 第三者のソフトウェアとデータ

MNT は、形態素解析に次のソフトウェアとデータを使用しています。

## sudachi-wasm333

- 配置: `public/vendor/sudachi/sudachi.js`(npm パッケージ sudachi-wasm333 1.0.4 から、辞書を除いて取り込み)
- 配布元: https://github.com/Benjas333/sudachi-wasm333
- ライセンス: Apache License 2.0(`public/LICENSE-2.0.txt`)

sudachi.rs(https://github.com/WorksApplications/sudachi.rs 、Copyright Works Applications Co., Ltd.、Apache License 2.0)を WebAssembly にしたものです。

## SudachiDict(small、20260723)

- 配布元: https://github.com/WorksApplications/SudachiDict
- 取得方法: リポジトリには含まず、`/dict/` へのリクエストに応じて、Worker が配布元の GitHub Releases から取得して返します(`src/dict.js`)。
- ライセンス: Apache License 2.0。辞書の一部は UniDic(Copyright (c) 2011-2013, The UniDic Consortium、BSD ライセンス)にもとづきます。全文は `public/vendor/sudachi/SudachiDict-LEGAL.txt` を参照してください。

## ABEJA CC-JA

- 用途: 「特徴」の基準値(`public/modern.js`)と、同一筆者の確率の式・信頼度(`public/calib.js`)。どちらも本文は含まず、集計した数値だけを使います。手順は `docs/modern-corpus.md` と `docs/calibration.md` にあります。
- 配布元: https://registry.opendata.aws/abeja-cc-ja/
- Common Crawl(https://commoncrawl.org/)をもとに ABEJA が作成した日本語データセットです。Common Crawl の利用規約(https://commoncrawl.org/terms-of-use)に従います。
