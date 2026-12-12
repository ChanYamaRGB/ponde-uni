import songsData from './DB/highDifficulty.mjs';

// スタンプ投稿で楽曲ループを開始／停止する機能。
// オンオフ設定は uni-score / profile と同じDBチャンネルに
// kind:"stamp-song-setting" のJSONメッセージとして保存し、
// Bot再起動後も維持する（トップレベルに id を持たないため
// uni-score の集計には混ざらない）。
const DB_CHANNEL_ID = '1463094897174380587';
const SETTING_KIND = 'stamp-song-setting';

// この2チャンネルでのみ機能する。他のチャンネルでスタンプを
// 投稿しても開始・停止とも反応しない。
export const STAMP_SONG_CHANNEL_IDS = new Set([
  '1185543219241562172',
  '1451463871922573343',
]);

const START_STICKER_ID = '1229639647861411922';
const STOP_STICKER_ID = '1231291282324721684';

const SEND_INTERVAL_MS = 20 * 60 * 1000;
const SESSION_DURATION_MS = 3 * 60 * 60 * 1000;

const allSongs = Object.values(songsData).flat();
const activeSessions = new Map(); // userId -> { interval, timeout }

let enabled = true; // 設定レコードが無い場合の初期状態
let settingMessage = null;
let loadPromise = null;
// 設定の読み込み・保存を直列化し、同時実行でレコードが二重に
// 作られないようにする。
let operationQueue = Promise.resolve();

function enqueue(operation) {
  const run = operationQueue.then(operation, operation);
  operationQueue = run.catch(() => {});
  return run;
}

async function loadSetting(client) {
  if (!loadPromise) {
    loadPromise = (async () => {
      const channel = await client.channels.fetch(DB_CHANNEL_ID);
      if (!channel || !channel.isTextBased()) {
        throw new Error('設定用DBチャンネルが見つかりません');
      }

      let before;
      while (true) {
        const options = { limit: 100 };
        if (before) options.before = before;

        const messages = await channel.messages.fetch(options);
        if (messages.size === 0) break;

        for (const msg of messages.values()) {
          if (!msg.author?.bot) continue;
          let parsed = null;
          try {
            parsed = JSON.parse(msg.content);
          } catch {
            continue;
          }
          if (parsed?.kind === SETTING_KIND && typeof parsed.enabled === 'boolean') {
            enabled = parsed.enabled;
            settingMessage = msg;
            return channel;
          }
        }

        if (messages.size < 100) break;
        const lastId = messages.last()?.id;
        if (!lastId || lastId === before) break;
        before = lastId;
      }
      return channel;
    })().catch((err) => {
      // 読み込みに失敗したら次回リトライできるようにする
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

export async function getStampSongState(client) {
  return enqueue(async () => {
    await loadSetting(client);
    return { enabled, activeCount: activeSessions.size };
  });
}

// 全体オンオフ。オフにした場合は実行中の楽曲送信もすべて止める。
// 戻り値の stoppedCount はオフ時に止めたセッション数。
export async function setStampSongEnabled(client, nextEnabled) {
  return enqueue(async () => {
    const channel = await loadSetting(client);
    const content = JSON.stringify({ kind: SETTING_KIND, enabled: nextEnabled });

    if (settingMessage) {
      await settingMessage.edit(content);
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
}

// 楽曲ループのセッションはユーザーごとに独立して管理する。
// 停止処理は「そのセッション自身」であることを確認してから行い、
// 再開始した後の新しいセッションを巻き込んで止めないようにする。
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
  if (existing) {
    clearInterval(existing.interval);
    clearTimeout(existing.timeout);
    activeSessions.delete(userId);
  }

  const session = { interval: null, timeout: null };
  session.interval = setInterval(async () => {
    try {
      const randomSong = allSongs[Math.floor(Math.random() * allSongs.length)];
      // 開始メッセージへの返信ではなく、チャンネルへメンション付きで送る。
      // 開始メッセージが削除されても送信が失敗しないようにするため。
      await channel.send(`<@${userId}> ${randomSong}`);
    } catch (err) {
      // 送信に失敗した場合は、このユーザーのセッションだけを止める。
      console.error('楽曲ループ送信に失敗しました:', err);
      stopSession(userId, session);
    }
  }, SEND_INTERVAL_MS);
  session.timeout = setTimeout(() => {
    stopSession(userId, session);
  }, SESSION_DURATION_MS);

  activeSessions.set(userId, session);
}

// スタンプ付きメッセージへの反応。対象チャンネル以外・全体オフの
// ときは何もしない。
export async function handleStampSongMessage(message) {
  if (!STAMP_SONG_CHANNEL_IDS.has(message.channel.id)) return;
  if (!message.stickers || message.stickers.size === 0) return;

  const stickerIds = [...message.stickers.values()].map((sticker) => sticker.id);
  const isStart = stickerIds.includes(START_STICKER_ID);
  const isStop = stickerIds.includes(STOP_STICKER_ID);
  if (!isStart && !isStop) return;

  try {
    await enqueue(() => loadSetting(message.client));
  } catch (err) {
    // 設定が読めない間は、オフ設定を無視して送信しないよう反応しない。
    console.error('スタンプ楽曲の設定読み込みに失敗しました:', err);
    return;
  }
  if (!enabled) return;

  // 開始と停止が同時にある場合は停止を優先する。
  if (isStop) {
    const session = activeSessions.get(message.author.id);
    if (session) stopSession(message.author.id, session);
  } else {
    startSession(message);
  }
}
