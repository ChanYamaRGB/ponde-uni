# pondeuni Bot


by CRGB

## Fluxer版（同居起動）

Discord版・VXTらいおんと同じコンテナで、Fluxer版を3つ目のクライアントとして起動します。
Fluxerにはスラッシュコマンド・ボタン・モーダルがまだ無いため、コマンドは
`!uni-gacha` のようなプレフィックス形式です（`!uni-help` で一覧表示）。

移植済みコマンド:

- `!uni-gacha` / `!uni-roulette 100` / `!uni-string bold Hello` / `!uni-intro`
- `!uni-message @user 本文` … その人の名前・アイコンで投稿（添付画像も引き継ぎ）
- `!uni-teamcourse 検索 キーワード` … 楽曲検索
- `!uni-teamcourse コース名 | 曲1 EXPERT | 曲2 MASTER | 曲3 ULTIMA | LIFE 10 MISS`
  … チームコース作成（完成テキストはDiscord版と同じ形式）
- `!uni-score add/remove/usable/tag/ranking` … ポイント管理（管理者専用）。
  Fluxer側のポイントはDiscord側とは別管理です
- `!uni-stamp-song on/off/status` … スタンプ楽曲機能のオンオフ（管理者専用）
- `!uni-emoji-count 2026 12` … カスタム絵文字使用回数の集計（管理者専用）
- キーワードAA返信、イベント・ブースト自動投稿、日替わりボーナス／楽曲の
  ボイスチャンネル名変更

カスタムプロフィール機能（`uni-profile`）は一旦保留で、Discord側も
コマンド登録と活動記録をコメントアウトしています。

環境変数（未設定の項目はスキップし、Discord側には影響しません）:

- `FLUXER_BOT_TOKEN` … Fluxer用botトークン（未設定ならFluxer版を起動しない）
- `FLUXER_GUILD_ID` … 対象コミュニティID（参加が1件だけなら自動判定）
- `FLUXER_EVENT_CHANNEL_ID` / `FLUXER_EVENT_DB_CHANNEL_ID` … イベント告知と記録用
- `FLUXER_BOOST_CHANNEL_ID` / `FLUXER_BOOST_DB_CHANNEL_ID` … ブースト告知と記録用
- `FLUXER_BONUS_CHANNEL_ID` … 日替わりボーナスのボイスチャンネル
- `FLUXER_SONG_CHANNEL_ID` … 日替わり楽曲のボイスチャンネル
- `FLUXER_SCORE_DB_CHANNEL_ID` … `!uni-score` のDBチャンネル
  （未設定なら uni-points-db `1583194116961865764` を使う）
- `FLUXER_STAMP_SONG_CHANNEL_IDS` … スタンプ楽曲の対象チャンネル（カンマ区切り）
- `FLUXER_STAMP_START_ID` / `FLUXER_STAMP_STOP_ID` … 開始／停止スタンプID。
  未設定の間はスタンプ投稿時にID・名前・チャンネルIDをログへ出すだけです
- `FLUXER_STAMP_ID_CHANNEL_ID` … スタンプID取得用チャンネル（設定時のみ有効）
- `FLUXER_EMOJI_EXCLUDED_CATEGORY_ID` … `!uni-emoji-count` で除外するカテゴリ（任意）
- `FLUXER_SCHEDULE_REQUEST_CHANNEL_ID` / `FLUXER_SCHEDULE_POST_CHANNEL_ID`
  … スケジュール画像の投稿依頼と投稿先（両方設定時のみ有効）

起動時ログに参加コミュニティとチャンネルの名前・IDを出すので、
チャンネルIDはそこから確認できます。

VXTらいおんのFluxer版も同じコンテナで同居起動します。
環境変数 `VX_FLUXER_BOT_TOKEN` にFluxer用botトークンを設定してください
（未設定の間は起動しません）。変換後は元投稿を削除し、Webhookで
投稿者の名前・アイコンで再投稿します（Webhookの管理権限が無い場合は
投稿者名付きの通常投稿へフォールバック）。
