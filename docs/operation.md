# 運用

[公式案内](https://www.nankai.co.jp/traffic/info/southern12000.html) と [年末年始の発表](https://www.nankai.co.jp/lib/company/news/pdf/261201_1.pdf) を参照。臨時変更は自動検出できないため、calendar.json に運行日と holiday または weekday を登録する。未確認の年末年始は表示対象外。PDF検証から14日経過すると検索を停止する。

main への push または Actions の Run workflow で検証する。PDF変更時は自動停止する。施行日、列、時刻、P印を前版と照合し、update.py の検査条件と HASH を更新する。新旧ダイヤの移行期間は公開対象を絞る。

継続取得と再掲載の条件を確認してから、Settings → Secrets and variables → Actions の Variables で PDF_WEEKLY を true にすると木曜4時21分（日本時間）に更新する。公開承認後は Settings → Pages で GitHub Actions を選び、PAGES_READY を true にして手動実行する。テスト失敗時はデプロイしない。停止は両変数を削除する。公開リポジトリでは長期無活動によるスケジュール停止に注意する。

チケットレスの巡回は無効。日別情報は許諾を確認した集計値のみ扱う。自動収集元は未接続。

## テスト

README の準備後に実行する。

```sh
python -m pytest test_update.py
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
```
