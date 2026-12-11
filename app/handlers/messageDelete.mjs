import { untrackMessage } from '../utils/profile-store.mjs';
import { isAllowedGuild } from '../utils/guild-guard.mjs';

export default async function(message) {
  if (message.guildId && !isAllowedGuild(message.guildId)) return;
  // プロフィールカード用の集計（OVER POWER）から、削除された投稿分を差し引く。
  // untrackMessage 内で例外は握っているため、他の処理には影響しない。
  await untrackMessage(message);
}
