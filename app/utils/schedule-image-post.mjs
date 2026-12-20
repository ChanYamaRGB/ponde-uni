import { AttachmentBuilder, EmbedBuilder } from "discord.js";

// スペース「CHUNITHMスケジュール画像投稿」の投稿ボタンで作られた依頼は、
// Muse側の定期実行が依頼用チャンネル（イベントDBチャンネル）へWebhookで送る。
// ponde-uni本体はその依頼を受け取り、スケジュール投稿チャンネルへembedで投稿する。
export const SCHEDULE_REQUEST_CHANNEL_ID = "1509445014906736750";
// Webhookが旧スケジュールチャンネルに作成されているため、そちらへ届いた依頼も受け付ける。
export const SCHEDULE_REQUEST_CHANNEL_IDS = [SCHEDULE_REQUEST_CHANNEL_ID, "1373867969163038730", "1584016053007290428"];
export const SCHEDULE_POST_CHANNEL_ID = "1583907161094754405";
export const SCHEDULE_RECORD_CHANNEL_ID = "1584016053007290428";
export const SCHEDULE_REQUEST_MARKER = "PONDE_UNI_SCHEDULE_IMAGE_REQUEST_V1";

const POSTED_TYPE = "schedule-image-posted";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MONTH_COLORS = {
  1: 0x0284c7,
  2: 0xdb2777,
  3: 0x16a34a,
  4: 0x7c3aed,
  5: 0x159947,
  6: 0x0284c7,
  7: 0xea580c,
  8: 0x2563eb,
  9: 0x7c3aed,
  10: 0xb45309,
  11: 0x0f766e,
  12: 0xdc2626,
};

// 同じ依頼を短時間に繰り返し処理しないための記録（プロセス内のみ）。
const lastAttemptAt = new Map();

function isValidRequestId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

function sanitizeFilename(value, year, month) {
  if (typeof value === "string" && /^chunithm-schedule-\d{4}-\d{2}\.png$/.test(value)) {
    return value;
  }
  return `chunithm-schedule-${year}-${String(month).padStart(2, "0")}.png`;
}

function parseColor(value, month) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    return value;
  }
  if (typeof value === "string") {
    const match = value.match(/^#?([0-9a-fA-F]{6})$/);
    if (match) return Number.parseInt(match[1], 16);
  }
  return MONTH_COLORS[month] ?? 0x0284c7;
}

// 依頼メッセージ本文を解析する。形式は次の2行。
// PONDE_UNI_SCHEDULE_IMAGE_REQUEST_V1
// {"requestId":"...","year":2026,"month":5,"title":"...","description":"...","filename":"...","color":"#159947"}
export function parseScheduleImageRequest(content) {
  if (typeof content !== "string") return null;
  const lines = content.trim().split(/\r?\n/);
  if (lines[0]?.trim() !== SCHEDULE_REQUEST_MARKER || !lines[1]) return null;

  let data;
  try {
    data = JSON.parse(lines.slice(1).join("\n"));
  } catch {
    return null;
  }

  const year = Number(data.year);
  const month = Number(data.month);
  if (!isValidRequestId(data.requestId)) return null;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;

  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.trim().slice(0, 256)
      : `${year}年${month}月 CHUNITHMスケジュール`;
  const description =
    typeof data.description === "string" && data.description.trim()
      ? data.description.trim().slice(0, 2000)
      : null;

  return {
    requestId: data.requestId,
    year,
    month,
    title,
    description,
    filename: sanitizeFilename(data.filename, year, month),
    color: parseColor(data.color, month),
  };
}

export function isScheduleImageRequestMessage(message) {
  return Boolean(
    SCHEDULE_REQUEST_CHANNEL_IDS.includes(message?.channelId) &&
      message?.webhookId &&
      message?.author?.bot &&
      parseScheduleImageRequest(message.content)
  );
}

export function buildScheduleEmbed(request) {
  return new EmbedBuilder().setImage(`attachment://${request.filename}`);
}

function parsePostedRecord(message) {
  if (!message?.author?.bot || message.webhookId) return null;
  try {
    const data = JSON.parse(message.content);
    if (data?.type === POSTED_TYPE && isValidRequestId(data.requestId)) {
      return data;
    }
  } catch {}
  return null;
}

async function fetchPostedRequestIds(requestChannel) {
  const messages = await requestChannel.messages.fetch({ limit: 100 });
  const posted = new Set();
  for (const message of messages.values()) {
    const record = parsePostedRecord(message);
    if (record) posted.add(record.requestId);
  }
  return posted;
}

async function downloadAttachment(attachment, fetchImpl) {
  if (!attachment?.url) throw new Error("依頼メッセージに画像が添付されていません");
  if (attachment.size && attachment.size > MAX_IMAGE_BYTES) {
    throw new Error("スケジュール画像が大きすぎます");
  }
  const isPng =
    attachment.contentType === "image/png" ||
    attachment.name?.toLowerCase().endsWith(".png");
  if (!isPng) throw new Error("スケジュール画像はPNG形式である必要があります");

  const response = await fetchImpl(attachment.url);
  if (!response.ok) {
    throw new Error(`スケジュール画像の取得に失敗しました (${response.status})`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("スケジュール画像のサイズが不正です");
  }
  return buffer;
}

// 依頼メッセージ1件を処理する。戻り値は処理結果を表す文字列。
export async function handleScheduleImageMessage(message, deps = {}) {
  if (!isScheduleImageRequestMessage(message)) return "ignored";
  const request = parseScheduleImageRequest(message.content);
  const now = deps.now ?? Date.now();

  const last = lastAttemptAt.get(request.requestId) ?? 0;
  if (!deps.force && now - last < 10 * 60 * 1000) return "skipped-recent";
  lastAttemptAt.set(request.requestId, now);

  const client = deps.client ?? message.client;
  const requestChannel =
    deps.requestChannel ?? message.channel ?? (await client.channels.fetch(message.channelId));
  const postChannel =
    deps.postChannel ?? (await client.channels.fetch(SCHEDULE_POST_CHANNEL_ID));
  if (!requestChannel?.isTextBased() || !postChannel?.isTextBased()) {
    throw new Error("スケジュール投稿用チャンネルを取得できませんでした");
  }

  const recordChannel =
    deps.recordChannel ??
    (requestChannel.id === SCHEDULE_RECORD_CHANNEL_ID
      ? requestChannel
      : await client.channels.fetch(SCHEDULE_RECORD_CHANNEL_ID));
  const postedIds = deps.postedIds ?? (await fetchPostedRequestIds(recordChannel));
  if (postedIds.has(request.requestId)) {
    await message.delete().catch(() => {});
    return "already-posted";
  }

  const attachment = message.attachments?.first?.() ?? null;
  const image = await downloadAttachment(attachment, deps.fetchImpl ?? fetch);
  const file = new AttachmentBuilder(image, { name: request.filename });
  const posted = await postChannel.send({
    embeds: [buildScheduleEmbed(request)],
    files: [file],
  });

  // 二重投稿防止のため、依頼を消す前に投稿済み記録を残す。
  await recordChannel.send(
    JSON.stringify({
      type: POSTED_TYPE,
      requestId: request.requestId,
      messageId: posted.id,
      year: request.year,
      month: request.month,
    })
  );
  await message.delete().catch(() => {});
  console.log(
    `[schedule-image] ${request.year}年${request.month}月のスケジュール画像をembed投稿しました (messageId=${posted.id})`
  );
  return "posted";
}

// Bot停止中に届いた依頼や、投稿に失敗して残った依頼を拾う。
export async function processPendingScheduleImageRequests(client, deps = {}) {
  if (!deps.requestChannel) {
    let total = 0;
    for (const channelId of SCHEDULE_REQUEST_CHANNEL_IDS) {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (channel?.isTextBased()) {
        total += await processPendingScheduleImageRequests(client, { ...deps, requestChannel: channel });
      }
    }
    return total;
  }
  const requestChannel = deps.requestChannel;
  if (!requestChannel?.isTextBased()) return 0;

  const messages = await requestChannel.messages.fetch({ limit: 100 });
  const postedIds = new Set();
  const requests = [];
  for (const message of messages.values()) {
    const record = parsePostedRecord(message);
    if (record) postedIds.add(record.requestId);
    if (isScheduleImageRequestMessage(message)) requests.push(message);
  }
  requests.sort((a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0));

  let processed = 0;
  for (const message of requests) {
    try {
      const result = await handleScheduleImageMessage(message, {
        ...deps,
        client,
        requestChannel,
        // 投稿記録はschedule-dbチャンネル側にあるため、依頼チャンネルの走査結果は渡さない。
        ...(requestChannel.id === SCHEDULE_RECORD_CHANNEL_ID ? { postedIds } : {}),
      });
      if (result === "posted" || result === "already-posted") processed += 1;
    } catch (error) {
      console.error("[schedule-image] 投稿依頼の処理に失敗しました:", error);
    }
  }
  return processed;
}

export function scheduleScheduleImageRequestPolling(client) {
  const timer = setInterval(() => {
    processPendingScheduleImageRequests(client).catch((error) => {
      console.error("[schedule-image] 投稿依頼の定期確認に失敗しました:", error);
    });
  }, 5 * 60 * 1000);
  timer.unref?.();
  return timer;
}
