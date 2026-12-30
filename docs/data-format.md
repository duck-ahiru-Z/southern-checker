# 入出力

data.json の table は up/down、weekday/holiday ごとに number、p、times を持つ。時刻は運行日0時からの分、非停車は null。進行方向順の12列で和歌山市のみ着発の2列。checked はJSTの確認日時。calendar は祝日ライブラリと calendar.json の個別指定から生成する。

許可済みの情報を追加する場合は daily/YYYY-MM-DD.json に配列で保存する。必要なキーは number（号数）、checked（オフセット付きISO日時）、source、model（10000か12000）。source は actual（実車）、operation（運用推定）、forecast（予測）、seat（座席表）。seat は model の代わりに total（1号車全席数50または64）を渡す。予約状態は記録しない。

records は日付/号数で重複を除く。実車以外の日別情報は24時間で検索から外す。履歴は前後31日内のみを読み込む。集計はブラウザで計算し、実績と情報源ごとの内訳を分ける。
