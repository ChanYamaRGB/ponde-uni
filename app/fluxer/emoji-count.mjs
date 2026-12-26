// Fluxer版 !uni-emoji-count 年 月（管理者専用）。
// チャンネル履歴とリアクションからカスタム絵文字の使用回数を集計し、
// 画像生成はDiscord版 createEmojiRankingImage を共有する。

import { AttachmentBuilder } from "@fluxerjs/core";
import { loadImage } from "@napi-rs/canvas";
import {
  createEmojiRankingImage,
  formatProgress,
} from "../commands/uni/uni-emoji-count.mjs";
import { collectionValues, fetchAllMessages } from "./db.mjs";

export const EMOJI_COUNT_USAGE = "使い方: `!uni-emoji-count 2026 12`（管理者専用）";

function emojiCreatedAt(id) {
  try {
    // FluxerのスノーフレークもDiscordと同じエポック（2015-01-01）基準。
    return new Date(Number((BigInt(id) >> 22n) + 1420070400000n));
  } catch {
    return null;
  }
}

function reactionsOf(message) {
  const reactions = message.reactions;
  if (!reactions) return [];
  if (Array.isArray(reactions)) return reactions;
  return collectionValues(reactions.cache ?? reactions);
}

// channels: [{ id, name, type, parentId, messages }] 形式で集計する（テスト可能）。
export async function countEmojiUsage(channels, { year, month, excludedCategoryId = null, onProgress = null }) {
  const monthStart = new Date(year, month - 1, 1);
  const monthEnd = new Date(year, month, 1);
  const emojiCounts = {};
  const emojiNames = {};

  const targets = channels.filter(
    (channel) =>
      (channel.type === 0 || channel.type === 5) &&
      channel.parentId !== excludedCategoryId,
  );

  let processed = 0;
  for (const channel of targets) {
    try {
      const messages = channel.messagesList ?? (await fetchAllMessages(channel));
      for (const message of messages) {
        const date = message.createdAt instanceof Date
          ? message.createdAt
          : new Date(message.createdTimestamp ?? message.createdAt);
        if (!(date >= monthStart && date < monthEnd)) continue;

        for (const [, name, id] of String(message.content ?? "").matchAll(/<a?:(\w+):(\d+)>/g)) {
          emojiCounts[id] = (emojiCounts[id] || 0) + 1;
          if (!emojiNames[id]) emojiNames[id] = name;
        }
        for (const reaction of reactionsOf(message)) {
          const emoji = reaction.emoji;
          if (emoji?.id) {
            emojiCounts[emoji.id] = (emojiCounts[emoji.id] || 0) + (reaction.count ?? 1);
            if (emoji.name && !emojiNames[emoji.id]) emojiNames[emoji.id] = emoji.name;
          }
        }
      }
    } catch (err) {
      console.warn(`[fluxer] チャンネル「${channel.name}」の取得失敗: ${err.message}`);
    }
    processed += 1;
    if (onProgress && (processed % 10 === 0 || processed === targets.length)) {
      await onProgress(Math.floor((processed / Math.max(1, targets.length)) * 100));
    }
  }

  return { emojiCounts, emojiNames, monthStart, monthEnd, totalChannels: targets.length };
}

export function buildEmojiLists({ emojiCounts, emojiNames, monthStart, monthEnd }, currentEmojis) {
  const availableIds = new Set(currentEmojis.map((emoji) => emoji.id));
  const current = currentEmojis
    .map((emoji) => ({
      id: emoji.id,
      name: emoji.name ?? "",
      url: emoji.url ?? null,
      count: emojiCounts[emoji.id] || 0,
    }))
    .filter((emoji) => {
      const createdAt = emojiCreatedAt(emoji.id);
      return !createdAt || createdAt < monthEnd;
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const deleted = Object.entries(emojiCounts)
    .filter(([id]) => !availableIds.has(id))
    .filter(([id]) => {
      const createdAt = emojiCreatedAt(id);
      return createdAt && createdAt >= monthStart && createdAt < monthEnd;
    })
    .map(([id, count]) => ({ id, name: emojiNames[id] || null, count, url: null }))
    .sort((a, b) => b.count - a.count || (a.name || "").localeCompare(b.name || ""));

  return { current, deleted };
}

async function fetchImageByUrl(url, fetchImpl) {
  if (!url) return null;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return null;
    return await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

export async function handleEmojiCountCommand(message, args, { client, config, reply, deps = {} }) {
  const year = Number(args[0]);
  const month = Number(args[1]);
  if (
    !Number.isInteger(year) || year < 2023 || year > 2030 ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    await reply(message, EMOJI_COUNT_USAGE);
    return true;
  }

  const guild =
    deps.guild ??
    message.guild ??
    (client && message.guildId
      ? await client.guilds.resolve(message.guildId).catch(() => null)
      : null);
  if (!guild) {
    await reply(message, "コミュニティを取得できませんでした。");
    return true;
  }

  const progressMessage = await reply(message, formatProgress(0));
  const editProgress = async (percent) => {
    try {
      await progressMessage?.edit?.(formatProgress(percent));
    } catch {}
  };

  let channels = deps.channels ?? collectionValues(guild.channels);
  if (!deps.channels && channels.length === 0 && guild.fetchChannels) {
    channels = await guild.fetchChannels().catch(() => []);
  }

  const counted = await countEmojiUsage(channels, {
    year,
    month,
    excludedCategoryId: config.emojiExcludedCategoryId ?? null,
    onProgress: editProgress,
  });

  if (Object.keys(counted.emojiCounts).length === 0) {
    await progressMessage?.edit?.(`${year}年${month}月のカスタム絵文字は見つかりませんでした。`)
      .catch(() => reply(message, `${year}年${month}月のカスタム絵文字は見つかりませんでした。`));
    return true;
  }

  let currentEmojis = deps.emojis ?? collectionValues(guild.emojis);
  if (!deps.emojis && currentEmojis.length === 0 && guild.fetchEmojis) {
    currentEmojis = await guild.fetchEmojis().catch(() => []);
  }
  const { current, deleted } = buildEmojiLists(counted, currentEmojis);

  try {
    const fetchImpl = deps.fetchImpl ?? fetch;
    const withImages = await Promise.all(
      [...current, ...deleted].map(async (emoji) => ({
        ...emoji,
        image: await fetchImageByUrl(emoji.url, fetchImpl),
      })),
    );
    const imageBuffer = await (deps.createEmojiRankingImage ?? createEmojiRankingImage)(
      year,
      month,
      withImages.slice(0, current.length),
      withImages.slice(current.length),
    );
    const payload = {
      content: "",
      files: [new AttachmentBuilder(imageBuffer, { name: "emoji-ranking.png" })],
    };
    if (progressMessage?.edit) {
      await progressMessage.edit(payload);
    } else {
      await reply(message, payload);
    }
  } catch (err) {
    console.error("[fluxer] 絵文字ランキング画像の生成に失敗しました:", err);
    const lines = [
      `${year}年${month}月のカスタム絵文字ランキング（多い順）`,
      ...current.map((emoji) => `:${emoji.name}: ${emoji.count}`),
    ];
    if (deleted.length > 0) {
      lines.push("", "削除済みのカスタム絵文字ランキング（多い順）");
      lines.push(...deleted.map((emoji) => `${emoji.name ? `:${emoji.name}:` : "（名称不明）"} ${emoji.count}`));
    }
    const text = lines.join("\n");
    if (progressMessage?.edit) await progressMessage.edit({ content: text }).catch(() => reply(message, text));
    else await reply(message, text);
  }
  return true;
}
