import { trackReactionAdd } from '../utils/profile-store.mjs';
import { isAllowedGuild } from '../utils/guild-guard.mjs';

export default async function(reaction, user) {
  const guildId = reaction.message?.guildId;
  if (guildId && !isAllowedGuild(guildId)) return;
  // プロフィールカード用の集計（OVER POWER）へ、付けられたリアクションを反映する。
  // trackReactionAdd 内で例外は握っているため、他の処理には影響しない。
  await trackReactionAdd(reaction, user);
}
