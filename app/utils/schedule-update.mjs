// 日替わりボーナスは月ごとに決まる。キーは "YYYY-MM"、値は曜日（0=日〜6=土）ごとのチャンネル名。
// エントリのない月は空白となり、チャンネル名は "---" になる。
export const BONUS_BY_MONTH = {
  "2026-12": {
    0: "💰 マップのファボ x2倍", // 日
    1: "🎲 マップマス数 +2", // 月
    2: "🤩 キャラクター EXP x1.5倍", // 火
    3: "🎲 マップマス数 +2", // 水
    4: "💰 マップのファボ x2倍", // 木
    5: "🎀 超アバターチャンス", // 金
    6: "🤩 キャラクター EXP x1.5倍" // 土
  },
  "2027-01": {
    0: "🎀 超アバターチャンス", // 日
    1: "🤩 キャラクター EXP x1.5倍", // 月
    2: "🎲 マップマス数 +2", // 火
    3: "💰 マップのファボ x2倍", // 水
    4: "🤩 キャラクター EXP x1.5倍", // 木
    5: "🎈 ログインチャレンジ +1回", // 金
    6: "🎲 マップマス数 +2" // 土
  }
};
// 🐧 ペンギンセレクション確定
// 💰 マップのファボ x2倍
// 🎲 マップマス数 +2
// 🤩 キャラクター EXP x1.5倍
// 🎀 超アバターチャンス

export default function schedule_update(client) {
  const updateChannelName = async () => {
    const now = new Date();
    const monthKey =
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const channelName = BONUS_BY_MONTH[monthKey]?.[now.getDay()] ?? "---";

    const bonus_channelId = "1349297616839770122";

    try {
      console.log(`チャンネルID ${bonus_channelId} を取得中...`);
      const channel = await client.channels.fetch(bonus_channelId);

      if (!channel || channel.type !== 2) {
        console.error("指定したチャンネルが見つからないか、ボイスチャンネルではありません。");
        return;
      }

      await channel.setName(channelName);
      console.log(`チャンネル名を「${channelName}」に変更しました`);
    } catch (error) {
      console.error("チャンネルの取得または変更に失敗しました:", error);
    }
  };

  const scheduleUpdate = () => {
    const now = new Date();
    const updateTime = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      7, 0, 0
    );

    if (updateTime < now) {
      updateTime.setDate(updateTime.getDate() + 1);
    }

    const delay = updateTime - now;
    console.log(`次の日替わりボーナスの更新は: ${updateTime.toLocaleString()} に予定されています`);

    setTimeout(() => {
      updateChannelName();
      scheduleUpdate();
    }, delay);
  };

  // 初回実行
  updateChannelName();
  scheduleUpdate();
}
