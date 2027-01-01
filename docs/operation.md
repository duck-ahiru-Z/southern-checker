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
3. 日本時間の前夜21時20分と当日4時10分に各全列車、8時20分・12時20分・17時20分に未取得の出発前列車、翌1時30分に日別集計を処理する。毎時10・30・50分と8・12・17・21時の20分に起動を試みる。遅れて起動した場合も判定時点の日本時間で直近の枠を選び、準備後も同じ枠を使用する。例として9時18分に起動すれば8時20分枠を処理する。日付が変わった後も0時20分までは直前の21時20分枠として当日分を扱う。3時間以上遅れた枠と、同一運行日・同一枠の観測履歴（集計は統計ファイル）がある枠はスキップする。起動確認だけの場合は南海にアクセスしない。未起動時は Actions の Run workflow で main と対象の JST 巡回枠を選択し、保存済みデータだけで再公開はオフにする。定刻と予備は同じ GitHub のスケジューラーに依存する。実行時刻や欠落した枠の復旧は保証されない。
4. アクセス制限に相当するエラーが出た場合、status.json に restricted を保存する。原因を解消してから管理者が解除する。3連続失敗はその回を停止する。同一運行日・号数・前夜／当日区分で最大2回、間隔5分以上。全列車を直列に処理すると最低約34分かかる。
5. 変更分はビルド前に data-changes として7日間退避する。定期観測はビルドに失敗しても検証済みの変更を bot が data に保存する。公開にはビルド成功が必要。競合や保存失敗時はデプロイしない。PAGES_READY はサイト公開の承認後に限る。

## 観測失敗の切り分け

### Cloudflare からの起動

専用 Worker `southern-checker-clock` は外部公開せず、UTC の 3・8・12・16・19・23 時の各 10・20・30 分に起動する。Cron は 1 枠で、1 日 18 回のうち日本時間の指定 6 回だけ main の check.yml に対象枠を渡す。残り 12 回は外部通信しない。南海へのアクセス、保存、公開は従来どおり GitHub Actions で行う。GitHub 標準の定期実行も予備として残し、同じ排他制御と保存履歴を使う。

- 初回と変更時は `wrangler deploy --config scheduler/wrangler.jsonc` を実行する。Cloudflare 側の時刻反映には時間がかかる場合がある。
- GitHub の fine-grained token はこのリポジトリだけに Actions の読み書きを許可し、`wrangler secret put GITHUB_TOKEN --config scheduler/wrangler.jsonc` の非表示入力で登録・更新する。期限切れ前に更新する。ファイルやチャットに貼らない。
- 両経路の収集停止には GitHub の OBSERVE_ENABLED を false にし、進行中のジョブを停止する。Worker からの起動依頼だけを止める場合は Worker の環境変数 PAUSED を true にする。GitHub の予備起動は継続する。
- 検証は GitHub の workflow_dispatch の履歴と check のサマリー、data の日別履歴、Pages の公開結果を照合する。Worker の正常終了だけでは取得成功を示さない。

### 巡回ログ

- ログの stage は操作中の工程、ms はその工程の経過時間。HTTP は直近の文書応答で、操作の失敗原因を直接示すものではない。URL、Cookie、HTML、個々の座席状態は記録しない。
- 1列車の応答待ちは最大100秒。巡回中だけ匿名ブラウザを共有し、列車ごとに新しいページを開いて処理後に閉じる。ブラウザの状態はファイルに書き出さない。初期文書の connect_ms は接続に要した時間（-1 は測定値なし）、response_start_ms は応答開始までの時間。これだけでは回線障害の原因を断定できない。応答待ちは画面遷移35秒、要素25秒。再試行は5分経過後に発車順で処理する。発車4分前以降は検索しない。連続3失敗とアクセス制限時の停止を優先する。
- partial は未取得あり、budget は120分の巡回枠に収まらないため途中終了。成功分を保存し、後続の対象枠で残りを処理する。対象枠がない場合は未確認のままになる。前日夜と当日を分け、時刻表全体に対する失敗・未試行の列車番号を実行サマリーに表示する。全列車枠は全列車、補完枠は開始時点で取得可能な未確認列車に対して成否を判定する。対象がなければ保存・公開も省略する。今回の対象の取得漏れや途中停止があると保存・公開の処理後に coverage ジョブが失敗する。過去の未取得は別にサマリーに残す。coverage 単独の再実行では再取得されない。
- 準備工程が例外で終了した場合、途中結果は interrupted-observations に最大7日間退避する。検証前のため自動では公開しない。ランナー消失や強制終了時の退避は保証されない。
