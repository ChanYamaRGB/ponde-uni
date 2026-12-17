# pondeuni Bot


by CRGB

## Fluxer版（同居起動）

Discord版・VXTらいおんと同じコンテナで、Fluxer版を3つ目のクライアントとして起動します。
Fluxerにはスラッシュコマンドがまだ無いため、コマンドは `!uni-gacha` のような
プレフィックス形式です（`!uni-help` で一覧表示）。

環境変数（未設定の項目はスキップし、Discord側には影響しません）:

- `FLUXER_BOT_TOKEN` … Fluxer用botトークン（未設定ならFluxer版を起動しない）
- `FLUXER_GUILD_ID` … 対象コミュニティID（参加が1件だけなら自動判定）
- `FLUXER_EVENT_CHANNEL_ID` / `FLUXER_EVENT_DB_CHANNEL_ID` … イベント告知と記録用
- `FLUXER_BOOST_CHANNEL_ID` / `FLUXER_BOOST_DB_CHANNEL_ID` … ブースト告知と記録用
- `FLUXER_BONUS_CHANNEL_ID` … 日替わりボーナスのボイスチャンネル
- `FLUXER_SONG_CHANNEL_ID` … 日替わり楽曲のボイスチャンネル

起動時ログに参加コミュニティとチャンネルの名前・IDを出すので、
チャンネルIDはそこから確認できます。

VXTらいおんのFluxer版も同じコンテナで同居起動します。
環境変数 `VX_FLUXER_BOT_TOKEN` にFluxer用botトークンを設定してください
（未設定の間は起動しません）。変換後は元投稿を削除し、Webhookで
投稿者の名前・アイコンで再投稿します（Webhookの管理権限が無い場合は
投稿者名付きの通常投稿へフォールバック）。
