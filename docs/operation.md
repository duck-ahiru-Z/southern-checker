# 運用

[公式案内](https://www.nankai.co.jp/traffic/info/southern12000.html) と [年末年始の発表](https://www.nankai.co.jp/lib/company/news/pdf/261201_1.pdf) を参照。臨時変更は自動検出できないため、calendar.json に運行日と holiday または weekday を登録する。未確認の年末年始は表示対象外。PDF検証から14日経過すると検索を停止する。

main への push または Actions の Run workflow で検証する。PDF変更時は自動停止する。施行日、列、時刻、P印を前版と照合し、update.py の検査条件と HASH を更新する。新旧ダイヤの移行期間は公開対象を絞る。

継続取得と再掲載の条件を確認してから、Settings → Secrets and variables → Actions の Variables で PDF_WEEKLY を true にすると木曜4時21分（日本時間）に更新する。公開承認後は Settings → Pages で GitHub Actions を選び、PAGES_READY を true にして手動実行する。テスト失敗時はデプロイしない。停止は両変数を削除する。公開リポジトリでは長期無活動によるスケジュール停止に注意する。

巡回は管理者による明示的な設定が必要。

## テスト

README の準備後に実行する。

```sh
python -m pytest test_update.py test_observe.py
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
```

## データブランチと巡回

DATA_READY が有効なとき、main への push と PR の検証では data の保存済み時刻表・観測結果を使う。巡回中の再公開は main の Run workflow で「保存済みデータだけで再公開」を選ぶ。巡回や data への書き込みは発生しない。検証中に data が更新された場合、古い版の公開は中止する。

既定では更新・公開とも停止。PR は読み取り専用で、main マージ後のみ保存できる。公開リポジトリの data ブランチも公開されるため、再配布許可と入力内容を事前に確認する。

1. DATA_READY=true で Run workflow を一度実行し data/timetable.json（data ブランチ直下）を初期化する。PDF_WEEKLY は週次確認用。
2. [非会員規約](https://www.club-nankai.jp/traffic/ticketless/onetime/kiyaku.html) と個別の許可範囲を確認した管理者のみ、SEAT_PROVIDER=ticketless と OBSERVE_ENABLED=true を設定する。規約同意後に匿名で座席表を表示し、個別座席・購入・決済は操作しない。SEAT_PROVIDER を未設定にすると集計ファイルの取込に切り替わる。停止は false に戻し、実行中のジョブをキャンセルする。
3. 日本時間の前夜21時20分と当日4時10分に各全列車、8時20分・12時20分・17時20分に未取得の出発前列車、翌1時30分に日別集計を処理する。GitHub の遅延に備えて指定枠から日付を逆算する。3時間以上遅れた枠は中止する。実行時刻や欠落した枠の復旧は保証されない。
4. アクセス制限に相当するエラーが出た場合、status.json に restricted を保存する。原因を解消してから管理者が解除する。3連続失敗はその回を停止する。同一運行日・号数・前夜／当日区分で最大2回、間隔5分以上。全列車を直列に処理すると最低約34分かかる。
5. 変更分はビルド前に data-changes として7日間退避する。定期観測はビルドに失敗しても検証済みの変更を bot が data に保存する。公開にはビルド成功が必要。競合や保存失敗時はデプロイしない。PAGES_READY はサイト公開の承認後に限る。
