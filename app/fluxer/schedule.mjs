// スケジュール画像投稿依頼のFluxer対応。
// 環境変数 FLUXER_SCHEDULE_REQUEST_CHANNEL_ID / FLUXER_SCHEDULE_POST_CHANNEL_ID
// が設定されているときだけ有効。依頼形式はDiscord版と同じ
// （マーカー＋JSON＋PNG添付）で、解析は parseScheduleImageRequest を共有する。

import { AttachmentBuilder, EmbedBuilder } from "@fluxerjs/core";
import { parseScheduleImageRequest } from "../utils/schedule-image-post.mjs";
import { collectionValues, fetchAllMessages, fetchTextChannel } from "./db.mjs";

const POSTED_KIND = "fluxer-schedule-image-posted";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const lastAttemptAt = new Map();

export function isFluxerScheduleRequest(message, config) {
  return Boolean(
    config.scheduleRequestChannelId &&
      config.schedulePostChannelId &&
      message?.channelId === config.scheduleRequestChannelId &&
      message?.author?.bot &&
      parseScheduleImageRequest(message.content),
  );
}

function firstAttachment(message) {
  const attachments = message.attachments;
  if (!attachments) return null;
  if (typeof attachments.first === "function") return attachments.first() ?? null;
  return collectionValues(attachments)[0] ?? null;
}

async function loadPostedRecords(client, requestChannel) {
  const messages = await fetchAllMessages(requestChannel).catch(() => []);
  const records = [];
  for (const message of messages) {
    if (client?.user?.id && message.author?.id !== client.user.id) continue;
    try {
      const data = JSON.parse(message.content);
      if (data?.kind === POSTED_KIND && data.requestId) records.push(data);
    } catch {}
  }
  return records;
}

export async function handleFluxerScheduleMessage(message, client, config, deps = {}) {
  if (!isFluxerScheduleRequest(message, config)) return "ignored";
  const request = parseScheduleImageRequest(message.content);
  const now = deps.now ?? Date.now();
  const last = lastAttemptAt.get(request.requestId) ?? 0;
  if (!deps.force && now - last < 10 * 60 * 1000) return "skipped-recent";
  lastAttemptAt.set(request.requestId, now);

  const requestChannel =
    deps.requestChannel ?? (await fetchTextChannel(client, config.scheduleRequestChannelId));
  const postChannel =
    deps.postChannel ?? (await fetchTextChannel(client, config.schedulePostChannelId));
  if (!requestChannel || !postChannel) {
    throw new Error("スケジュール投稿用チャンネルを取得できませんでした");
  }

  const postedRecords = deps.postedRecords ?? (await loadPostedRecords(client, requestChannel));
  const postedIds = deps.postedIds ?? new Set(postedRecords.map((record) => record.requestId));
  if (postedIds.has(request.requestId)) {
    await message.delete().catch(() => {});
    return "already-posted";
  }

  const attachment = firstAttachment(message);
  if (!attachment?.url) throw new Error("依頼メッセージに画像が添付されていません");
  if (attachment.size && attachment.size > MAX_IMAGE_BYTES) {
    throw new Error("スケジュール画像が大きすぎます");
  }
  const filename = attachment.filename ?? attachment.name ?? request.filename;
  const isPng =
    attachment.contentType === "image/png" || filename?.toLowerCase().endsWith(".png");
  if (!isPng) throw new Error("スケジュール画像はPNG形式である必要があります");

  const response = await (deps.fetchImpl ?? fetch)(attachment.url);
  if (!response.ok) {
    throw new Error(`スケジュール画像の取得に失敗しました (${response.status})`);
  }
  const image = Buffer.from(await response.arrayBuffer());
  if (image.length === 0 || image.length > MAX_IMAGE_BYTES) {
    throw new Error("スケジュール画像のサイズが不正です");
  }

  const embed = new EmbedBuilder()
    .setTitle(request.title)
    .setColor(request.color)
    .setImage(`attachment://${request.filename}`)
    .setFooter({ text: "CHUNITHMスケジュール" })
    .setTimestamp(new Date());
  if (request.description) embed.setDescription(request.description);

  const payload = {
    embeds: [embed],
    files: [new AttachmentBuilder(image, { name: request.filename })],
  };
  let posted = null;
  let updated = false;
  const existing = postedRecords.find(
    (record) =>
      Number(record.year) === request.year &&
      Number(record.month) === request.month &&
      typeof record.messageId === "string" &&
      record.messageId,
  );
  if (existing && typeof postChannel.messages?.fetch === "function") {
    const target = await postChannel.messages.fetch(existing.messageId).catch(() => null);
    if (target) {
      posted = await target.edit({ ...payload, attachments: [] });
      updated = true;
    }
  }
  if (!posted) posted = await postChannel.send(payload);

  await requestChannel.send(
    JSON.stringify({
      kind: POSTED_KIND,
      requestId: request.requestId,
      messageId: posted.id,
      year: request.year,
      month: request.month,
    }),
  );
  await message.delete().catch(() => {});
  console.log(
    `[fluxer] ${request.year}年${request.month}月のスケジュール画像をembed${updated ? "編集して更新" : "投稿"}しました (messageId=${posted.id})`,
  );
  return updated ? "updated" : "posted";
}

export async function processPendingFluxerScheduleRequests(client, config, deps = {}) {
  if (!config.scheduleRequestChannelId || !config.schedulePostChannelId) return 0;
  const requestChannel =
    deps.requestChannel ?? (await fetchTextChannel(client, config.scheduleRequestChannelId));
  if (!requestChannel) return 0;

  const messages = await fetchAllMessages(requestChannel).catch(() => []);
  const postedRecords = await loadPostedRecords(client, requestChannel);
  const requests = messages
    .filter((message) => isFluxerScheduleRequest(message, config))
    .sort((a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0));

  let processed = 0;
  for (const message of requests) {
    try {
      const result = await handleFluxerScheduleMessage(message, client, config, {
        ...deps,
        requestChannel,
        postedRecords,
      });
      if (result === "posted" || result === "updated" || result === "already-posted") processed += 1;
    } catch (error) {
      console.error("[fluxer] スケジュール画像の投稿依頼の処理に失敗しました:", error);
    }
  }
  return processed;
}

export function scheduleFluxerSchedulePolling(client, config) {
  if (!config.scheduleRequestChannelId || !config.schedulePostChannelId) return null;
  const timer = setInterval(() => {
    processPendingFluxerScheduleRequests(client, config).catch((error) => {
      console.error("[fluxer] スケジュール画像の投稿依頼の定期確認に失敗しました:", error);
    });
  }, 5 * 60 * 1000);
  timer.unref?.();
  return timer;
}
