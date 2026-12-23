import path from "path";

const __dirname = path.dirname(new URL(import.meta.url).pathname);
const EVENT_ASSETS = path.join(__dirname, "..", "assets", "events");

const EVENT_CHANNEL_ID = "1509439643156873226";
const EVENT_DB_CHANNEL_ID = "1509445014906736750";

export const EVENTS = [
  {
    id: "pmarusama",
    start: "2026-10-22",
    end: "2026-12-30",
    file: "pmarusama.png"
  },
  {
    id: "gesen",
    start: "2026-10-29",
    end: "2026-12-30",
    file: "gesen.png"
  },
  {
    id: "musedash",
    start: "2026-10-29",
    end: "2026-12-30",
    file: "musedash.png"
  },
  {
    id: "kaguya",
    start: "2026-12-10",
    end: "2027-02-03",
    file: "kaguya.png"
  },
  {
    id: "tanoc",
    start: "2026-12-10",
    end: "2027-02-03",
    file: "tanoc.png"
  },
  {
    id: "danmeshi",
    start: "2026-12-10",
    end: "2027-02-03",
    file: "danmeshi.png"
  },
  {
    id: "datealive",
    start: "2026-12-10",
    end: "2027-02-03",
    file: "datealive.png"
  },
  {
    id: "unlock-juman",
    start: "2026-12-10",
    end: "2027-02-03",
    file: "unlock-juman.png"
  },
  // からめるは期間限定ではないため、終了日は暫定で開始から1年後。
  // 新バージョン情報が出たら、その開始までに終了日を変更する。
  {
    id: "watanare",
    start: "2026-12-24",
    end: "2027-02-03",
    file: "watanare.png"
  },
  {
    id: "mate-campaign-12",
    start: "2026-12-24",
    end: "2027-02-24",
    file: "mate-campaign-12.png"
  },
  // 第2回ボイス争奪キャラクター人気投票。投票期間は
  // 2026-12-24 7:00〜2027-01-21 1:59のため、終了日は前日の
  // 2027-01-20として、翌日（1/21）午前2時に告知を削除する。
  {
    id: "voice-vote-2",
    start: "2026-12-24",
    end: "2027-01-20",
    file: "voice-vote-2.png"
  },
  {
    id: "karameru",
    start: "2026-12-10",
    end: "2027-12-10",
    file: "karameru.png"
  }
];

// 日本時間（JST）の今日を "YYYY-MM-DD" で返す。
export function todayJstStr(nowMs = Date.now()) {
  const jst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// "YYYY-MM-DD" の日本時間 hour:00 を表す時刻（ms）を返す。
export function jstDateTimeMs(dateStr, hour) {
  return Date.parse(
    `${dateStr}T${String(hour).padStart(2, "0")}:00:00+09:00`
  );
}

// 次に日本時間 hour:00 になる時刻（ms）を返す。
export function nextJstHourMs(hour, nowMs = Date.now()) {
  const jst = new Date(nowMs + 9 * 60 * 60 * 1000);
  let candidate =
    Date.UTC(
      jst.getUTCFullYear(),
      jst.getUTCMonth(),
      jst.getUTCDate(),
      hour
    ) - 9 * 60 * 60 * 1000;

  if (candidate <= nowMs) {
    candidate += 24 * 60 * 60 * 1000;
  }

  return candidate;
}

async function getEventDB(channel) {

  const messages =
    await channel.messages.fetch({ limit: 100 });

  const data = [];

  for (const msg of messages.values()) {

    if (!msg.author.bot) continue;

    try {

      const parsed = JSON.parse(msg.content);

      if (parsed.eventId) {

        data.push({
          message: msg,
          data: parsed
        });
      }

    } catch {}
  }

  return data;
}

export async function updateEvents(client, nowMs = Date.now()) {

  const postChannel =
    await client.channels.fetch(EVENT_CHANNEL_ID);

  const dbChannel =
    await client.channels.fetch(EVENT_DB_CHANNEL_ID);

  if (
    !postChannel?.isTextBased() ||
    !dbChannel?.isTextBased()
  ) {
    return;
  }

  const today = todayJstStr(nowMs);

  // DBは最初に1回だけ取得して全イベントで使い回す
  // （以前はイベントごと（6回）に100件取得を繰り返していた）
  const dbEntries = await getEventDB(dbChannel);
  const dbByEventId = new Map(
    dbEntries.map(entry => [entry.data.eventId, entry])
  );

  for (const event of EVENTS) {

    const dbEntry = dbByEventId.get(event.id);

    // 投稿は開始日の朝7時（JST）から、削除は終了日の翌日午前2時（JST）から。
    // 起動時にもこの判定で処理するため、Bot停止中に時刻を過ぎていた場合は
    // 起動時に遅れて投稿・削除される。
    const postAt = jstDateTimeMs(event.start, 7);
    const deleteAt =
      jstDateTimeMs(event.end, 2) + 24 * 60 * 60 * 1000;

    // ===== 投稿期間内（開始日の朝7時〜終了日、JST） =====
    if (nowMs >= postAt && today <= event.end) {

      // 画像ファイル形式（assets/events の画像を添付して投稿）
      if (event.file) {

        const filePath = path.join(EVENT_ASSETS, event.file);

        if (dbEntry) {

          try {

            const targetMsg =
              await postChannel.messages.fetch(
                dbEntry.data.messageId
              );

            // 旧形式（URL投稿）のままなら、同じ投稿を画像添付に差し替える
            if (!targetMsg.attachments || targetMsg.attachments.size === 0) {
              await targetMsg.edit({ content: "", files: [filePath] });
            }

          } catch {

            // 投稿消えてた
            const newMsg =
              await postChannel.send({ files: [filePath] });

            dbEntry.data.messageId = newMsg.id;

            await dbEntry.message.edit(
              JSON.stringify(dbEntry.data)
            );
          }

        } else {

          // 新規投稿
          const newMsg =
            await postChannel.send({ files: [filePath] });

          // DB保存
          await dbChannel.send(
            JSON.stringify({
              eventId: event.id,
              messageId: newMsg.id
            })
          );
        }

        continue;
      }

      // DBあり
      if (dbEntry) {

        try {

          const targetMsg =
            await postChannel.messages.fetch(
              dbEntry.data.messageId
            );

          // 内容が変わった時だけ編集する
          // （以前は10分ごとに同じ内容で編集していた）
          if (targetMsg.content !== event.content) {
            await targetMsg.edit(event.content);
          }

        } catch {

          // 投稿消えてた
          const newMsg =
            await postChannel.send(event.content);

          dbEntry.data.messageId = newMsg.id;

          await dbEntry.message.edit(
            JSON.stringify(dbEntry.data)
          );
        }

      } else {

        // 新規投稿
        const newMsg =
          await postChannel.send(event.content);

        // DB保存
        await dbChannel.send(
          JSON.stringify({
            eventId: event.id,
            messageId: newMsg.id
          })
        );
      }
    }

    // ===== 終了日の翌日午前2時以降 =====
    else if (nowMs >= deleteAt) {

      if (dbEntry) {

        try {

          const targetMsg =
            await postChannel.messages.fetch(
              dbEntry.data.messageId
            );

          await targetMsg.delete();

        } catch {}

        await dbEntry.message.delete();
      }
    }
  }
}

// 毎日午前2時（終了したイベントの削除）と朝7時（開始したイベントの投稿）に
// 日本時間で updateEvents を実行する。
export function scheduleEventUpdates(client) {
  const scheduleDaily = (hour) => {
    const tick = () => {
      setTimeout(async () => {
        try {
          await updateEvents(client);
        } catch (error) {
          console.error("イベント告知の更新に失敗しました:", error);
        }
        tick();
      }, nextJstHourMs(hour) - Date.now());
    };

    tick();
  };

  scheduleDaily(2);
  scheduleDaily(7);
}
