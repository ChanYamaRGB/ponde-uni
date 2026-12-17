// Fluxer版の管理者判定。
// コミュニティオーナー、または Administrator 権限を持つメンバーだけを管理者とする。
// 権限を取得できない場合は安全側（管理者ではない）に倒す。

import { PermissionFlags } from "@fluxerjs/core";

function hasAdministrator(member) {
  try {
    return Boolean(member?.permissions?.has?.(PermissionFlags.Administrator));
  } catch {
    return false;
  }
}

export async function isFluxerAdmin(message, client = null) {
  try {
    const guild =
      message.guild ??
      (client && message.guildId
        ? await client.guilds.resolve(message.guildId).catch(() => null)
        : null);

    if (guild?.ownerId && guild.ownerId === message.author?.id) return true;
    if (hasAdministrator(message.member)) return true;

    // メンバーがキャッシュに無い場合は取得してから判定する。
    if (!message.member && guild?.members?.resolve && message.author?.id) {
      const member = await guild.members.resolve(message.author.id).catch(() => null);
      return hasAdministrator(member);
    }
    return false;
  } catch {
    return false;
  }
}
