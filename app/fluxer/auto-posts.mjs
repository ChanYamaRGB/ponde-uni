// Fluxer版の自動投稿。
// イベント・ブースト日の判定や日替わりの内容はDiscord版と同じデータを使い、
// 投稿先だけFluxer側のチャンネルに切り替える。
// 投稿済み記録はFluxer側の記録用チャンネルへJSONで残す（Discord側とは別）。

import fs from "fs";
import path from "path";
import { AttachmentBuilder } from "@fluxerjs/core";
import {
  EVENTS,
  todayJstStr,
  jstDateTimeMs,
  nextJstHourMs,
} from "../utils/eventMessages.mjs";
import { isBoostDay } from "../utils/boostDates.mjs";
import { BONUS_BY_MONTH } from "../utils/schedule-update.mjs";
import {
  getJstDateParts,
  pickDailySong,
  dailySongChannelName,
} from "../utils/song-update.mjs";
import channelNamePools from "../utils/DB/songs.mjs";

const __dirname = path.dirname(new URL(import.meta.url).pathname);
const EVENT_ASSETS = path.join(__dirname, "..", "assets", "events");
const BOOST_IMAGE = path.join(__dirname, "..", "utils", "DB", "boost.png");

function attachment(filePath) {
  return new AttachmentBuilder(fs.readFileSync(filePath), {
    name: path.basename(filePath),
  });
}

function isOwnRecord(client, message) {
  if (client.user?.id) return message.author?.id === client.user.id;
  return Boolean(message.author?.bot);
}

async function fetchTextChannel(client, channelId, label) {
  if (!channelId) {
    console.log(`[fluxer] ${label}は未設定のためスキップします。`);
    return null;
  }
  const channel = await client.channels.fetch(channelId).catch((error) => {
    console.error(`[fluxer] ${label}（${channelId}）を取得できませんでした:`, error);
    return null;
  });
  if (!channel?.isTextBased?.()) {
    console.error(`[fluxer] ${label}（${channelId}）がテキストチャンネルではありません。`);
    return null;
  }
  return channel;
}

async function loadRecords(client, dbChannel, limit = 100) {
  const messages = await dbChannel.messages.fetch({ limit });
  const records = [];
  for (const message of messages.values()) {
    if (!isOwnRecord(client, message)) continue;
    try {
      records.push({ message, data: JSON.parse(message.content) });
    } catch {}
  }
  return records;
}

export async function updateFluxerEvents(client, config, nowMs = Date.now()) {
  const postChannel = await fetchTextChannel(
    client,
    config.eventChannelId,
    "イベント告知チャンネル",
  );
  const dbChannel = await fetchTextChannel(
    client,
    config.eventDbChannelId,
    "イベント記録チャンネル",
  );
  if (!postChannel || !dbChannel) return;

  const today = todayJstStr(nowMs);
  const records = await loadRecords(client, dbChannel);
  const byEventId = new Map(
    records
      .filter((record) => record.data?.eventId)
      .map((record) => [record.data.eventId, record]),
  );

  for (const event of EVENTS) {
    const record = byEventId.get(event.id);
    const postAt = jstDateTimeMs(event.start, 7);
    const deleteAt = jstDateTimeMs(event.end, 2) + 24 * 60 * 60 * 1000;

    if (nowMs >= postAt && today <= event.end) {
      if (!event.file) continue;
      const filePath = path.join(EVENT_ASSETS, event.file);

      if (record) {
        try {
          const target = await postChannel.messages.fetch(record.data.messageId);
          if (!target.attachments || target.attachments.size === 0) {
            await target.edit({ content: "", files: [attachment(filePath)] });
          }
        } catch {
          const posted = await postChannel.send({ files: [attachment(filePath)] });
          record.data = {
            kind: "fluxer-event",
            eventId: event.id,
            messageId: posted.id,
          };
          await record.message.edit({ content: JSON.stringify(record.data) });
        }
      } else {
        const posted = await postChannel.send({ files: [attachment(filePath)] });
        await dbChannel.send(
          JSON.stringify({
            kind: "fluxer-event",
            eventId: event.id,
            messageId: posted.id,
          }),
        );
      }
      continue;
    }

    if (nowMs >= deleteAt && record) {
      try {
        const target = await postChannel.messages.fetch(record.data.messageId);
        await target.delete();
      } catch {}
      await record.message.delete().catch(() => {});
    }
  }
}

async function loadBoostRecord(client, dbChannel) {
  const records = await loadRecords(client, dbChannel, 20);
  return (
    records.find(
      (record) =>
        record.data?.kind === "fluxer-boost" && record.data?.messageId,
    ) ?? null
  );
}

async function deleteBoostPost(client, config) {
  const postChannel = await fetchTextChannel(
    client,
    config.boostChannelId,
    "ブースト告知チャンネル",
  );
  const dbChannel = await fetchTextChannel(
    client,
    config.boostDbChannelId,
    "ブースト記録チャンネル",
  );
  if (!postChannel || !dbChannel) return;

  const record = await loadBoostRecord(client, dbChannel);

  if (record) {
    try {
      const target = await postChannel.messages.fetch(record.data.messageId);
      await target.delete();
      console.log("[fluxer] ブースト告知を削除しました。");
    } catch {}
    await record.message.delete().catch(() => {});
  }

  // 記録更新の失敗などで記録に残らなかった告知も拾って消す。
  // 告知チャンネルは他の告知と共用のため、自分が投稿した
  // ブースト告知の本文と一致するものだけを対象にする。
  try {
    const messages = await postChannel.messages.fetch({ limit: 50 });
    for (const message of messages.values()) {
      if (!isOwnRecord(client, message)) continue;
      if (message.content?.trim() !== "# ブースト日です‼️") continue;
      await message.delete().catch(() => {});
      console.log("[fluxer] 記録にないブースト告知を削除しました。");
    }
  } catch {}
}

export async function updateFluxerBoost(client, config, nowMs = Date.now()) {
  const today = todayJstStr(nowMs);
  // isBoostDay はローカル日付で判定する既存関数。DockerのTZはAsia/Tokyoで、
  // ここでもJSTの年月日をそのまま渡して判定をそろえる。
  const [year, month, day] = today.split("-").map(Number);
  const jstDate = new Date(year, month - 1, day);

  if (!isBoostDay(jstDate)) {
    await deleteBoostPost(client, config);
    return;
  }

  const postChannel = await fetchTextChannel(
    client,
    config.boostChannelId,
    "ブースト告知チャンネル",
  );
  const dbChannel = await fetchTextChannel(
    client,
    config.boostDbChannelId,
    "ブースト記録チャンネル",
  );
  if (!postChannel || !dbChannel) return;

  const record = await loadBoostRecord(client, dbChannel);
  if (record?.data?.date === today) {
    // 既に今日の告知がある。投稿が消えていた場合だけ出し直す。
    try {
      await postChannel.messages.fetch(record.data.messageId);
      return;
    } catch {}
  } else if (record) {
    // 前回分の告知が残っていたら先に消す（連続ブースト日・削除漏れ対策）。
    try {
      const old = await postChannel.messages.fetch(record.data.messageId);
      await old.delete();
    } catch {}
  }

  const posted = await postChannel.send({
    content: "# ブースト日です‼️",
    files: [attachment(BOOST_IMAGE)],
  });
  const data = { kind: "fluxer-boost", messageId: posted.id, date: today };
  if (record) {
    await record.message.edit({ content: JSON.stringify(data) });
  } else {
    await dbChannel.send(JSON.stringify(data));
  }
  console.log("[fluxer] ブースト告知を投稿しました。");
}

export async function deleteFluxerBoostAfterDay(client, config, nowMs = Date.now()) {
  const yesterdayMs = nowMs - 24 * 60 * 60 * 1000;
  const [year, month, day] = todayJstStr(yesterdayMs).split("-").map(Number);
  if (!isBoostDay(new Date(year, month - 1, day))) return;
  await deleteBoostPost(client, config);
}

async function renameVoiceChannel(client, channelId, label, newName) {
  if (!channelId) {
    console.log(`[fluxer] ${label}は未設定のためスキップします。`);
    return;
  }
  const channel = await client.channels.fetch(channelId).catch((error) => {
    console.error(`[fluxer] ${label}（${channelId}）を取得できませんでした:`, error);
    return null;
  });
  if (!channel || channel.type !== 2) {
    console.error(`[fluxer] ${label}（${channelId}）がボイスチャンネルではありません。`);
    return;
  }
  if (channel.name === newName) return;
  await channel.edit({ name: newName });
  console.log(`[fluxer] ${label}を「${newName}」に変更しました。`);
}

export async function updateFluxerBonusChannel(client, config, nowMs = Date.now()) {
  const { dateStr, weekday } = getJstDateParts(nowMs);
  const monthKey = dateStr.slice(0, 7);
  const name = BONUS_BY_MONTH[monthKey]?.[weekday] ?? "---";
  await renameVoiceChannel(
    client,
    config.bonusChannelId,
    "日替わりボーナスチャンネル",
    name,
  );
}

export async function updateFluxerSongChannel(client, config, nowMs = Date.now()) {
  const { dateStr, weekday } = getJstDateParts(nowMs);
  const name = dailySongChannelName(
    weekday,
    pickDailySong(dateStr, channelNamePools[weekday]),
  );
  if (!name) return;
  await renameVoiceChannel(
    client,
    config.songChannelId,
    "日替わり楽曲チャンネル",
    name,
  );
}

async function runAll(client, config, nowMs, { boostPhase }) {
  const jobs = [
    ["イベント告知", () => updateFluxerEvents(client, config, nowMs)],
    [
      "ブースト告知",
      () =>
        boostPhase === "delete"
          ? deleteFluxerBoostAfterDay(client, config, nowMs)
          : updateFluxerBoost(client, config, nowMs),
    ],
    ["日替わりボーナス", () => updateFluxerBonusChannel(client, config, nowMs)],
    ["日替わり楽曲", () => updateFluxerSongChannel(client, config, nowMs)],
  ];

  for (const [label, job] of jobs) {
    try {
      await job();
    } catch (error) {
      console.error(`[fluxer] ${label}の更新に失敗しました:`, error);
    }
  }
}

export async function runFluxerAutoPosts(client, config, nowMs = Date.now()) {
  await runAll(client, config, nowMs, { boostPhase: "post" });
}

// Discord版と同じく、午前2時に終了分を消し、朝7時に開始分を投稿する（JST）。
export function scheduleFluxerAutoPosts(client, config) {
  const scheduleDaily = (hour, boostPhase) => {
    const tick = () => {
      setTimeout(async () => {
        await runAll(client, config, Date.now(), { boostPhase });
        tick();
      }, nextJstHourMs(hour) - Date.now());
    };
    tick();
  };

  scheduleDaily(2, "delete");
  scheduleDaily(7, "post");
}
