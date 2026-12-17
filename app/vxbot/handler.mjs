// x-vxtwitter-ja-bot（単体版リポジトリ）から同居用に取り込んだファイル。
// メッセージを受けて、変換リンクを投稿する処理。
// Discord.js への依存は deps（sendAsAuthor）として外から渡すので、
// モックだけでテストできる。

import {
  extractXPostUrls,
  hasOtherUrls,
  isJapanesePost,
  buildVxUrl,
} from './xlink.mjs';
import { fetchPostInfo } from './postInfo.mjs';

const NO_MENTIONS = { parse: [], repliedUser: false };

/**
 * @param {object} message Discord.js の Message 相当
 * @param {object} deps
 * @param {Function} [deps.sendAsAuthor] 投稿者の名前・アイコンで投稿する関数（失敗時は通常投稿へフォールバック）
 * @param {boolean} [deps.deleteOriginal] 変換後に元メッセージを削除するか（既定 true、サーバー内のみ）
 * @param {boolean} [deps.suppressOriginalEmbed] 削除できない場合に元メッセージの埋め込みを消すか（既定 true）
 * @param {number} [deps.maxUrlsPerMessage] 1メッセージで変換する上限（既定 5）
 * @param {Function} [deps.fetchPostInfo] テスト用の差し替え
 * @param {Function} [deps.decoratePayload] 投稿ペイロードへEmbed等を足す関数（Fluxer用）
 * @returns {Promise<{converted:number, deletedOriginal:boolean}>}
 */
export async function handleMessage(message, deps) {
  const {
    sendAsAuthor = null,
    deleteOriginal = true,
    suppressOriginalEmbed = true,
    maxUrlsPerMessage = 5,
    fetchPostInfo: fetchInfo = fetchPostInfo,
    decoratePayload = null,
  } = deps;

  if (!message?.content || message.author?.bot) {
    return { converted: 0, deletedOriginal: false };
  }

  const urls = extractXPostUrls(message.content).slice(0, maxUrlsPerMessage);
  if (urls.length === 0) return { converted: 0, deletedOriginal: false };

  let converted = 0;
  let first = true;
  // 元メッセージの削除はサーバー内のみ（DMでは他人のメッセージを消せない）。
  const willDeleteOriginal =
    deleteOriginal && Boolean(message.guildId) && typeof message.delete === 'function';

  // 元メッセージを消す場合に備え、URL以外の文章と添付を引き継ぐ。
  let preservedText = '';
  if (willDeleteOriginal) {
    preservedText = message.content;
    for (const u of urls) {
      preservedText = preservedText.split(`||${u.raw}||`).join(' ');
      preservedText = preservedText.split(u.raw).join(' ');
    }
    preservedText = preservedText
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const preservedFiles = willDeleteOriginal && message.attachments
    ? [...message.attachments.values()].map((a) => ({
        attachment: a.url,
        name: a.name ?? undefined,
        spoiler: Boolean(a.spoiler),
      }))
    : [];

  // 投稿者の名前・アイコンで投稿する（Webhook）。使えない場合は通常投稿。
  async function sendAsPoster(payload, { withAuthorPrefix = false } = {}) {
    if (sendAsAuthor && message.guildId) {
      const sent = await sendAsAuthor(message, payload).catch(() => null);
      if (sent) return sent;
    }
    const content = withAuthorPrefix
      ? `<@${message.author.id}> ${payload.content}`
      : payload.content;
    return message.channel.send({ ...payload, content });
  }

  for (const post of urls) {
    try {
      const info = await fetchInfo(post);
      const japanese = info ? isJapanesePost(info) : null;
      const vxUrl = buildVxUrl(post, japanese);
      let content = post.spoiler ? `||${vxUrl}||` : vxUrl;
      if (first && preservedText) content = `${preservedText}\n${content}`;

      let payload = { content, allowedMentions: NO_MENTIONS };
      if (decoratePayload) {
        payload = await decoratePayload(payload, { post, info, vxUrl, japanese });
      }

      const { followUpPayloads = [], ...mainPayload } = payload;

      if (first && willDeleteOriginal) {
        // 元メッセージを消すため返信形式にはせず、投稿者の名前・アイコンで
        // 投稿する（Webhookが使えない場合は投稿者名を添えた通常投稿）。
        await sendAsPoster(
          {
            ...mainPayload,
            ...(preservedFiles.length > 0
              ? { files: [...(mainPayload.files ?? []), ...preservedFiles] }
              : {}),
          },
          { withAuthorPrefix: true },
        );
        first = false;
      } else if (first) {
        await message.reply(mainPayload);
        first = false;
      } else {
        await message.channel.send(mainPayload);
      }

      // 続きのEmbedギャラリー（11枚目以降）など、追加メッセージを送る。
      for (const followUp of followUpPayloads) {
        if (willDeleteOriginal) {
          await sendAsPoster(followUp, { withAuthorPrefix: false });
        } else {
          await message.channel.send(followUp);
        }
      }
      converted += 1;

    } catch (err) {
      console.error(`[vx] 変換に失敗しました (${post.id}):`, err);
    }
  }

  // 変換リンクを出せたら、元の投稿は削除する。
  // 「メッセージの管理」権限が無い等で削除できない場合は、代わりに
  // 元のx.com埋め込みだけを消す（他のURLの埋め込みは消さない）。
  let deletedOriginal = false;
  if (converted > 0 && willDeleteOriginal) {
    deletedOriginal = await message.delete()
      .then(() => true)
      .catch(() => false);
  }
  if (
    converted > 0 &&
    !deletedOriginal &&
    suppressOriginalEmbed &&
    !hasOtherUrls(message.content, urls) &&
    typeof message.suppressEmbeds === 'function'
  ) {
    await message.suppressEmbeds(true).catch(() => {});
  }

  return { converted, deletedOriginal };
}
