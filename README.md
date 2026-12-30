# Southern Checker

南海電鉄の特急サザンで、指定席車両がサザン・プレミアムの運行予定かを調べる非公式サイトです。土休日の公式P印と、取得できた場合は1号車の全席数を使います。座席表からの推定は運行実績には含めません。判定材料のない列車は未確認です。

## 手元で動かす

Node.js 24 と Python 3.13 または 3.14 を使います。仮想環境で次を実行してください。

```sh
pip install -r requirements.txt
python update.py
npm ci
npm run dev
```

[上り](https://www.nankai.co.jp/lib/traffic/express/sazan/pdf/sazan_up.pdf) と [下り](https://www.nankai.co.jp/lib/traffic/express/sazan/pdf/sazan_down.pdf) を取得済みなら、作業直下に up.pdf と down.pdf を置き、更新の代わりに `python update.py --local` を使えます。ローカル版の確認日時は両ファイルの更新日時のうち古い方です。古いファイルは使用しないでください。

[運用](docs/operation.md) ・ [データ](docs/data-format.md) ・ [構成](docs/architecture.md)
