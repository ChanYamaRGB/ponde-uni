// Fluxer版 !uni-score（管理者専用）。
// DBはFluxer側 uni-points-db を新規DBとして使う。
// Discord側のポイントとは別管理（ユーザーIDも別）。

import { AttachmentBuilder, EmbedBuilder } from "@fluxerjs/core";
import { TAGS, createRankingImage } from "../commands/uni/uni-score.mjs";
import { fetchTextChannel, loadJsonRecords } from "./db.mjs";

export const SCORE_USAGE = [
  "使い方（管理者専用）:",
  "`!uni-score add @user 100` 獲得ポイントを追加",
  "`!uni-score remove @user 100` 獲得ポイントを減算",
  "`!uni-score usable add @user 100` 使用可能ポイントを追加",
  "`!uni-score usable remove @user 100` 使用可能ポイントを減算",
  "`!uni-score tag @user BOOST` タグ適用（BOOST / COURSE / ROLE_NAME / ROLE_COLOR）",
  "`!uni-score ranking` ランキング画像を表示",
  "※Fluxer側のポイントはDiscord側とは別管理です。",
].join("\n");

export function parseUserId(token) {
  const match = String(token ?? "").match(/^(?:<@!?(\d+)>|(\d+))$/);
  return match ? (match[1] ?? match[2]) : null;
}

async function getEntries(client, config, deps) {
  const channel =
    deps.dbChannel ?? (await fetchTextChannel(client, config.scoreDbChannelId));
  if (!channel) return null;
  const records = await loadJsonRecords(client, channel);
  return {
    channel,
    entries: records.filter((record) => record.data.id),
  };
}

async function upsert(channel, entries, userId, mutate, create) {
  let entry = entries.find((record) => record.data.id === userId);
  if (!entry) {
    const data = create();
    const message = await channel.send(JSON.stringify(data));
    entry = { message, data };
    entries.push(entry);
    return entry;
  }
  mutate(entry.data);
  await entry.message.edit({ content: JSON.stringify(entry.data) });
  return entry;
}

async function resolveDisplayName(message, client, userId) {
  const guild = message.guild ?? null;
  const member = guild?.members?.resolve
    ? await guild.members.resolve(userId).catch(() => null)
    : null;
  if (member) return member.displayName ?? member.user?.username ?? userId;
  const mentioned = (message.mentions ?? []).find?.((user) => user.id === userId);
  return mentioned?.globalName ?? mentioned?.username ?? userId;
}

export async function handleScoreCommand(message, args, { client, config, reply, deps = {} }) {
  const sub = String(args[0] ?? "").toLowerCase();
  if (!["add", "remove", "usable", "tag", "ranking"].includes(sub)) {
    await reply(message, SCORE_USAGE);
    return true;
  }

  const loaded = await getEntries(client, config, deps);
  if (!loaded) {
    await reply(message, "DBチャンネルが見つかりません。");
    return true;
  }
  const { channel, entries } = loaded;

  if (sub === "ranking") {
    const guild = message.guild ?? null;
    const rows = [];
    for (const { data } of entries) {
      const member = guild?.members?.resolve
        ? await guild.members.resolve(data.id).catch(() => null)
        : null;
      // コミュニティに参加していないメンバーは表示しない（Discord版と同じ）。
      // ギルドを取得できない場合はID表示で出す。
      if (guild && !member) continue;
      rows.push({
        name: member?.displayName ?? member?.user?.username ?? data.id,
        points: data.points ?? 0,
        usable: data.usable ?? 0,
      });
    }
    if (rows.length === 0) {
      await reply(message, "まだポイントデータがありません。");
      return true;
    }
    const sorted = rows.sort((a, b) => b.points - a.points).slice(0, 20);
    const image = await (deps.createRankingImage ?? createRankingImage)(sorted);
    const embed = new EmbedBuilder().setColor(0xf1c40f).setImage("attachment://ranking.png");
    await reply(message, {
      embeds: [embed],
      files: [new AttachmentBuilder(image, { name: "ranking.png" })],
    });
    return true;
  }

  // usable は type が先に来る: !uni-score usable add @user 100
  let type = null;
  let rest = args.slice(1);
  if (sub === "usable") {
    type = String(rest[0] ?? "").toLowerCase();
    rest = rest.slice(1);
    if (type !== "add" && type !== "remove") {
      await reply(message, SCORE_USAGE);
      return true;
    }
  }

  const userId = parseUserId(rest[0]);
  if (!userId) {
    await reply(message, SCORE_USAGE);
    return true;
  }
  const name = await resolveDisplayName(message, client, userId);

  if (sub === "tag") {
    const tagName = String(rest[1] ?? "").toUpperCase();
    const tag = TAGS[tagName];
    if (!tag) {
      await reply(message, SCORE_USAGE);
      return true;
    }
    const point = tag.points;
    await upsert(
      channel,
      entries,
      userId,
      (data) => { data.usable = (data.usable ?? 0) + point; },
      () => ({ id: userId, points: 0, usable: point }),
    );
    const sign = point >= 0 ? "+" : "";
    const embed = new EmbedBuilder()
      .setTitle("🏷 タグポイント適用")
      .setDescription(
        `**${name}** に **${tagName}** を適用しました\nポイント変動： **${sign}${point}pt**`,
      )
      .setColor(tag.color);
    await reply(message, { embeds: [embed] });
    return true;
  }

  const value = Number(rest[1]);
  if (!Number.isInteger(value) || value < 1) {
    await reply(message, SCORE_USAGE);
    return true;
  }

  if (sub === "add") {
    await upsert(
      channel,
      entries,
      userId,
      (data) => {
        data.points = (data.points ?? 0) + value;
        data.usable = (data.usable ?? 0) + value;
      },
      () => ({ id: userId, points: value, usable: value }),
    );
    await reply(message, `${name} に **${value}pt 追加**しました（使用可能 **+${value}pt**）`);
    return true;
  }

  const entry = entries.find((record) => record.data.id === userId);
  if (!entry) {
    await reply(message, "データが存在しません。");
    return true;
  }

  if (sub === "remove") {
    entry.data.points = Math.max(0, (entry.data.points ?? 0) - value);
    entry.data.usable = Math.max(0, (entry.data.usable ?? 0) - value);
    await entry.message.edit({ content: JSON.stringify(entry.data) });
    await reply(message, `${name} から **${value}pt 削除**しました（使用可能 **-${value}pt**）`);
    return true;
  }

  // usable add / remove（removeはマイナス突入OK。Discord版と同じ）
  entry.data.usable = (entry.data.usable ?? 0) + (type === "add" ? value : -value);
  await entry.message.edit({ content: JSON.stringify(entry.data) });
  await reply(
    message,
    type === "add"
      ? `${name} に使用可能ポイントを **${value}pt 追加**しました`
      : `${name} から使用可能ポイントを **${value}pt 削除**しました`,
  );
  return true;
}
