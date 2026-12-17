// カスタムプロフィール機能は一旦保留（2026-12-18）。活動記録も止める。
// import { trackReactionAdd } from '../utils/profile-store.mjs';
import { isAllowedGuild } from '../utils/guild-guard.mjs';

export default async function(reaction, user) {
  const guildId = reaction.message?.guildId;
  if (guildId && !isAllowedGuild(guildId)) return;
  // プロフィールカード用の集計（OVER POWER）へ、付けられたリアクションを反映する。
  // trackReactionAdd 内で例外は握っているため、他の処理には影響しない。
  // 再開時は上のimportとこの呼び出しのコメントを外す。
  // await trackReactionAdd(reaction, user);
}
