// Fluxerで「その人の名前・アイコン」で投稿するためのWebhook共通処理。
// Fluxerでは取得したWebhookにトークンが含まれず実行できないため、
// 自分が作った古いWebhookは消してから作り直す（再起動のたびに増えないように）。

const webhookCache = new Map();

// Discord形式の添付（{attachment: URL}）をFluxer形式（{url}）へ変換する。
export function toFluxerPayload(payload) {
  if (!payload?.files) return payload;
  return {
    ...payload,
    files: payload.files.map((file) =>
      file?.attachment ? { url: file.attachment, name: file.name } : file,
    ),
  };
}

// channel に username/avatarUrl で投稿する。使えない場合は null を返す
// （呼び出し側で通常投稿へフォールバックする）。
export async function sendViaWebhook(client, channel, payload, { username, avatarUrl, webhookName }) {
  if (!channel?.createWebhook || !channel?.fetchWebhooks) return null;
  if (typeof channel.isThread === "function" && channel.isThread()) return null;

  const cacheKey = `${channel.id}:${webhookName}`;
  let webhook = webhookCache.get(cacheKey);
  if (!webhook) {
    const hooks = await channel.fetchWebhooks().catch(() => []);
    for (const hook of hooks) {
      if (hook.user?.id === client?.user?.id && hook.name === webhookName) {
        await hook.delete().catch(() => {});
      }
    }
    webhook = await channel.createWebhook({ name: webhookName });
    webhookCache.set(cacheKey, webhook);
  }

  try {
    const sent = await webhook.send(
      {
        ...toFluxerPayload(payload),
        username: String(username ?? "ponde-uni").slice(0, 80),
        ...(avatarUrl ? { avatarUrl } : {}),
      },
      true,
    );
    return sent ?? true;
  } catch (err) {
    webhookCache.delete(cacheKey); // 消されたWebhook等は次回作り直す
    throw err;
  }
}

export function clearWebhookCache() {
  webhookCache.clear();
}
