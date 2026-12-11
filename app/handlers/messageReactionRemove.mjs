import { trackReactionRemove } from '../utils/profile-store.mjs';
import { isAllowedGuild } from '../utils/guild-guard.mjs';

export default async function(reaction, user) {
  const guildId = reaction.message?.guildId;
  if (guildId && !isAllowedGuild(guildId)) return;
  // プロフィールカード用の集計（OVER POWER）から、外されたリアクション分を差し引く。
  // trackReactionRemove 内で例外は握っているため、他の処理には影響しない。
  await trackReactionRemove(reaction, user);
}
