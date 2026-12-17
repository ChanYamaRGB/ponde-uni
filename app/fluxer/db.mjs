// Fluxer側DBチャンネル（JSONメッセージを記録として使う）の共通処理。

export function collectionValues(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (typeof collection.values === "function") return [...collection.values()];
  return [];
}

export async function fetchTextChannel(client, channelId) {
  if (!client || !channelId) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel) return null;
  if (typeof channel.isTextBased === "function" && !channel.isTextBased()) return null;
  return channel;
}

// DBチャンネルの全メッセージを古い方へ辿って取得する。
export async function fetchAllMessages(channel) {
  const all = [];
  let before;
  while (true) {
    const options = { limit: 100 };
    if (before) options.before = before;
    const messages = await channel.messages.fetch(options);
    const list = collectionValues(messages);
    if (list.length === 0) break;
    all.push(...list);
    if (list.length < 100) break;
    const last = typeof messages.last === "function" ? messages.last() : list[list.length - 1];
    if (!last?.id || last.id === before) break;
    before = last.id;
  }
  return all;
}

export function parseJsonRecord(message) {
  try {
    const data = JSON.parse(message.content);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

// 自分（bot）の投稿だけを記録として読む。
export async function loadJsonRecords(client, channel) {
  const messages = await fetchAllMessages(channel);
  const records = [];
  for (const message of messages) {
    if (client?.user?.id) {
      if (message.author?.id !== client.user.id) continue;
    } else if (!message.author?.bot) {
      continue;
    }
    const data = parseJsonRecord(message);
    if (data) records.push({ message, data });
  }
  return records;
}
