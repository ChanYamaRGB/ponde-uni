const DB_CHANNEL_ID = "1465227812884578346";

const TARGET_CHANNEL_ID = "1155482638493171782";

// ブースト日は月ごとに決まる。キーは "YYYY-MM"、値はその月のブースト日の配列。
// エントリのない月はブースト日なし（投稿しない）ため、
// 投稿し終わった翌月は自動で空白になる。
export const BOOST_DATES_BY_MONTH = {
  "2026-11": [22, 23, 29, 30],
  "2026-12": [12, 19, 26, 29]
};

export function isBoostDay(date) {
  const key =
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  return (BOOST_DATES_BY_MONTH[key] ?? []).includes(date.getDate());
}

function parseJSON(content) {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

async function loadData(channel) {
  const messages = await channel.messages.fetch({ limit: 10 });

  for (const msg of messages.values()) {
    if (!msg.author.bot) continue;

    const parsed = parseJSON(msg.content);
    if (parsed && parsed.messageId) {
      return { message: msg, data: parsed };
    }
  }

  return null;
}

async function saveData(channel, data, oldMessage = null) {
  if (oldMessage) {
    await oldMessage.edit(JSON.stringify(data));
    return oldMessage;
  }

  return await channel.send(JSON.stringify(data));
}

async function fetchContext(client) {
  const dbChannel = await client.channels.fetch(DB_CHANNEL_ID);
  if (!dbChannel || !dbChannel.isTextBased()) return null;

  const channel = await client.channels.fetch(TARGET_CHANNEL_ID);
  if (!channel || !channel.isTextBased()) return null;

  const dataEntry = await loadData(dbChannel);

  return { dbChannel, channel, dataEntry };
}

// 告知とDB記録を削除する
async function deletePost(client) {
  const ctx = await fetchContext(client);
  if (!ctx) return;

  const { channel, dataEntry } = ctx;
  if (!dataEntry?.data?.messageId) return;

  try {
    const oldMsg = await channel.messages.fetch(dataEntry.data.messageId);
    await oldMsg.delete();
    console.log("ブースト告知を削除しました");
  } catch {
    console.log("メッセージは既に削除されています");
  }

  await dataEntry.message.delete().catch(() => {});
}

// 7時チェック：対象日なら投稿する。
// 対象日以外で告知が残っていたら削除する（午前2時の削除が
// Bot停止などで実行されなかった場合の保険）。
export async function postOrDelete(client, now = new Date()) {
  /* ---------- 対象日：投稿 ---------- */
  if (isBoostDay(now)) {
    const ctx = await fetchContext(client);
    if (!ctx) return;

    const { dbChannel, channel, dataEntry } = ctx;
    if (dataEntry?.data?.messageId) return;

    const msg = await channel.send({
      content: "# ブースト日です‼️",
      files: [
        "utils/DB/boost.png"
      ]
    });

    await saveData(
      dbChannel,
      { messageId: msg.id },
      dataEntry?.message
    );

    console.log("ブースト告知を投稿しました");
    return;
  }

  /* ---------- 対象日以外：残っていたら削除 ---------- */
  await deletePost(client);
}

// 午前2時チェック：前日が対象日だった場合に、
// その翌日として告知を削除する。
export async function deleteAfterBoostDay(client, now = new Date()) {
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  );

  if (!isBoostDay(yesterday)) return;

  await deletePost(client);
}

export default function schedule_post(client) {

  const scheduleDaily = (hour, fn) => {
    const tick = () => {
      const now = new Date();
      const next = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        hour, 0, 0
      );

      if (next < now) {
        next.setDate(next.getDate() + 1);
      }

      setTimeout(() => {
        fn(client);
        tick();
      }, next - now);
    };

    tick();
  };

  // 投稿は朝7時、削除はブースト日の翌日午前2時
  scheduleDaily(7, postOrDelete);
  scheduleDaily(2, deleteAfterBoostDay);
}
