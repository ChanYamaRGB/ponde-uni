// ponde-uniの機能を使えるサーバーを、現在の専用サーバー1つに限定する。
// 他のサーバーやDMでは、コマンド・メッセージ処理・リアクション集計を
// すべて無効にする（変換bot側は別アプリのため影響を受けない）。
//
// 対象サーバーの決め方:
// 1. 環境変数 PONDE_GUILD_ID があればそれを使う。
// 2. 無ければ、起動時に既存の専用チャンネル（DB・告知など）の所属
//    サーバーから自動判定する（main.mjs の detectAllowedGuild）。
// 判定が終わるまでの数秒間だけ制限なしになる。

let allowedGuildId = process.env.PONDE_GUILD_ID || null;

export function getAllowedGuildId() {
  return allowedGuildId;
}

export function setAllowedGuildId(guildId) {
  if (process.env.PONDE_GUILD_ID) return allowedGuildId;
  allowedGuildId = guildId;
  return allowedGuildId;
}

export function isAllowedGuild(guildId) {
  if (!allowedGuildId) return true; // 自動判定前
  return Boolean(guildId) && guildId === allowedGuildId;
}
