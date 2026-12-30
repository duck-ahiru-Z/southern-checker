# 入出力

data.json の table は up/down、weekday/holiday ごとに number、p、times を持つ。時刻は運行日0時からの分、非停車は null。進行方向順の12列で和歌山市のみ着発の2列。checked はJSTの確認日時。calendar は祝日ライブラリと calendar.json の個別指定から生成する。

許可済みの情報を追加する場合は daily/YYYY-MM-DD.json に配列で保存する。必要なキーは number（号数）、checked（オフセット付きISO日時）、source、model（10000か12000）。source は actual（実車）、operation（運用推定）、forecast（予測）、seat（座席表）。seat は model の代わりに total（1号車全席数50または64）を渡す。予約状態は記録しない。

records は日付/号数で重複を除く。実車以外の日別情報は24時間で検索から外す。履歴は前後31日内のみを読み込む。集計はブラウザで計算し、実績と情報源ごとの内訳を分ける。

## data ブランチ

- timetable.json は検証した時刻表、日付、確認日時を保持する。
- imports/YYYY-MM-DD-night.json と imports/YYYY-MM-DD-day.json は許諾済み集計値の交換用。キーは号数の文字列、値は1号車の総席数のみ。欠落は取得失敗となる。checked は取込確認時刻であり実車確認時刻ではない。
- daily/YYYY-MM-DD.json は運行日、号数、上下、ダイヤ、P印、始発時刻、前夜・当日区分、実行枠、確認日時、総席数、推定、根拠、結果、前回との差を記録する。同じ列車の前夜と当日の両方を保存する。公開画面には成功した観測のみ反映する。
- statistics/YYYY-MM-DD.json は試行・成功数、P印対象と一致数、比較可能数と変化数、最新推定の本数を持つ。公式P印のない列車は一致率の分母から外す。観測履歴はブランチに保持し、配信はカレンダー期間に限定する。
- status.json は巡回の停止・完了状態。サイトの dist/status.json は別物で、配信JSONのSHA-256のみを保持する。
