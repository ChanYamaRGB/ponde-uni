// Fluxer版スタンプ楽曲機能。
// オンオフ設定はFluxer側DBチャンネル（既定は uni-points-db）に
// kind:"fluxer-stamp-song-setting" のJSONで保存する。
// 対象チャンネルと開始/停止スタンプIDは環境変数で受け取り、
// 未設定の間はスタンプ投稿時にID等をログへ出すだけにする
// （yyさんがスタンプをアップロードしてIDを確認できるように）。

import songsData from "../utils/DB/highDifficulty.mjs";
import { fetchTextChannel, loadJsonRecords } from "./db.mjs";

const SETTING_KIND = "fluxer-stamp-song-setting";
const DEFAULT_SEND_INTERVAL_MS = 20 * 60 * 1000;
const DEFAULT_SESSION_DURATION_MS = 3 * 60 * 60 * 1000;

const allSongs = Object.values(songsData).flat();

export function createFluxerStampSong(deps = {}) {
  const sendIntervalMs = deps.sendIntervalMs ?? DEFAULT_SEND_INTERVAL_MS;
  const sessionDurationMs = deps.sessionDurationMs ?? DEFAULT_SESSION_DURATION_MS;
  const random = deps.random ?? Math.random;
  const songs = deps.songs ?? allSongs;
  const log = deps.log ?? console.log;

  const activeSessions = new Map(); // userId -> { interval, timeout }
  let enabled = true;
  let settingMessage = null;
  let loadedForChannelId = null;
  let operationQueue = Promise.resolve();

  function enqueue(operation) {
    const run = operationQueue.then(operation, operation);
    operationQueue = run.catch(() => {});
    return run;
  }

  async function loadSetting(client, config) {
    const channel =
      deps.dbChannel ?? (await fetchTextChannel(client, config.scoreDbChannelId));
    if (!channel) throw new Error("設定用DBチャンネルが見つかりません");
    if (loadedForChannelId === channel.id) return channel;
    const records = await loadJsonRecords(client, channel);
    const record = records.find(
      (item) => item.data.kind === SETTING_KIND && typeof item.data.enabled === "boolean",
    );
    if (record) {
      enabled = record.data.enabled;
      settingMessage = record.message;
    }
    loadedForChannelId = channel.id;
    return channel;
  }

  function stopSession(userId, session) {
    if (activeSessions.get(userId) !== session) return;
    clearInterval(session.interval);
    clearTimeout(session.timeout);
    activeSessions.delete(userId);
  }

  function startSession(message) {
    const userId = message.author.id;
    const channel = message.channel;
    const existing = activeSessions.get(userId);
    if (existing) stopSession(userId, existing);

    const session = { interval: null, timeout: null };
    session.interval = setInterval(async () => {
      try {
        const song = songs[Math.floor(random() * songs.length)];
        await channel.send(`<@${userId}> ${song}`);
      } catch (err) {
        console.error("[fluxer] 楽曲ループ送信に失敗しました:", err);
        stopSession(userId, session);
      }
    }, sendIntervalMs);
    session.timeout = setTimeout(() => stopSession(userId, session), sessionDurationMs);
    activeSessions.set(userId, session);
  }

  return {
    async getState(client, config) {
      return enqueue(async () => {
        await loadSetting(client, config);
        return { enabled, activeCount: activeSessions.size };
      });
    },

    async setEnabled(client, config, nextEnabled) {
      return enqueue(async () => {
        const channel = await loadSetting(client, config);
        const content = JSON.stringify({ kind: SETTING_KIND, enabled: nextEnabled });
        if (settingMessage) {
          await settingMessage.edit({ content });
        } else {
          settingMessage = await channel.send(content);
        }
        enabled = nextEnabled;
        let stoppedCount = 0;
        if (!enabled) {
          stoppedCount = activeSessions.size;
          for (const [userId, session] of [...activeSessions]) {
            stopSession(userId, session);
          }
        }
        return { enabled, stoppedCount, activeCount: activeSessions.size };
      });
    },

    // スタンプ付きメッセージへの反応。処理したら true。
    async handleMessage(message, client, config) {
      const stickers = message.stickers ?? [];
      if (!stickers.length) return false;

      // スタンプID取得用チャンネル（環境変数設定時のみ）
      if (config.stampIdChannelId && message.channelId === config.stampIdChannelId) {
        const sticker = stickers[0];
        await message.reply(`スタンプ「${sticker.name}」のID:\n\`${sticker.id}\``);
        return true;
      }

      const channelIds = config.stampSongChannelIds ?? [];
      const startId = config.stampStartId ?? null;
      const stopId = config.stampStopId ?? null;

      // 未設定の間は、ID確認用にログへ出すだけにする。
      if (channelIds.length === 0 || !startId || !stopId) {
        for (const sticker of stickers) {
          log(
            `[fluxer] スタンプ投稿: id=${sticker.id} name=${sticker.name} channelId=${message.channelId}` +
              "（FLUXER_STAMP_SONG_CHANNEL_IDS / FLUXER_STAMP_START_ID / FLUXER_STAMP_STOP_ID 未設定のため未動作）",
          );
        }
        return true;
      }

      if (!channelIds.includes(message.channelId)) return false;
      const stickerIds = stickers.map((sticker) => sticker.id);
      const isStart = stickerIds.includes(startId);
      const isStop = stickerIds.includes(stopId);
      if (!isStart && !isStop) return false;

      try {
        await enqueue(() => loadSetting(client, config));
      } catch (err) {
        console.error("[fluxer] スタンプ楽曲の設定読み込みに失敗しました:", err);
        return true;
      }
      if (!enabled) return true;

      // 開始と停止が同時にある場合は停止を優先する（Discord版と同じ）。
      if (isStop) {
        const session = activeSessions.get(message.author.id);
        if (session) stopSession(message.author.id, session);
      } else {
        startSession(message);
      }
      return true;
    },

    // テスト用: 全セッション停止
    stopAll() {
      for (const [userId, session] of [...activeSessions]) {
        stopSession(userId, session);
      }
    },
    get activeCount() {
      return activeSessions.size;
    },
  };
}

export const fluxerStampSong = createFluxerStampSong();
