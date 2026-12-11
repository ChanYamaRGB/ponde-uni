// x-vxtwitter-ja-bot（単体版リポジトリ）から同居用に取り込んだファイル。
// メッセージを受けて、変換リンクと11枚目以降のメディアを投稿する処理。
// Discord.js への依存は deps（makeAttachment / downloadMedia）として外から渡すので、
// モックだけでテストできる。

import {
  extractXPostUrls,
  hasOtherUrls,
  isJapanesePost,
  buildVxUrl,
  splitMedia,
  attachmentName,
  GALLERY_LIMIT,
  ATTACHMENT_LIMIT,
} from './xlink.mjs';
import { fetchPostInfo } from './postInfo.mjs';

const NO_MENTIONS = { parse: [], repliedUser: false };

/**
 * @param {object} message Discord.js の Message 相当
 * @param {object} deps
 * @param {(media:object)=>Promise<Buffer|null>} deps.downloadMedia 失敗・容量超過時は null
 * @param {(buffer:Buffer, opts:{name:string,description:string,spoiler:boolean})=>any} deps.makeAttachment
 * @param {Function} [deps.sendAsAuthor] 投稿者の名前・アイコンで投稿する関数（失敗時は通常投稿へフォールバック）
 * @param {boolean} [deps.deleteOriginal] 変換後に元メッセージを削除するか（既定 true、サーバー内のみ）
 * @param {boolean} [deps.suppressOriginalEmbed] 削除できない場合に元メッセージの埋め込みを消すか（既定 true）
 * @param {number} [deps.maxUrlsPerMessage] 1メッセージで変換する上限（既定 5）
 * @param {Function} [deps.fetchPostInfo] テスト用の差し替え
 * @returns {Promise<{converted:number, overflowMessages:number}>}
 */
export async function handleMessage(message, deps) {
  const {
    downloadMedia,
    makeAttachment,
    sendAsAuthor = null,
    deleteOriginal = true,
    suppressOriginalEmbed = true,
    maxUrlsPerMessage = 5,
    fetchPostInfo: fetchInfo = fetchPostInfo,
  } = deps;

  if (!message?.content || message.author?.bot) {
    return { converted: 0, overflowMessages: 0, deletedOriginal: false };
  }

  const urls = extractXPostUrls(message.content).slice(0, maxUrlsPerMessage);
  if (urls.length === 0) return { converted: 0, overflowMessages: 0, deletedOriginal: false };

  let converted = 0;
  let overflowMessages = 0;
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

      if (first && willDeleteOriginal) {
        // 元メッセージを消すため返信形式にはせず、投稿者の名前・アイコンで
        // 投稿する（Webhookが使えない場合は投稿者名を添えた通常投稿）。
        await sendAsPoster(
          {
            content,
            allowedMentions: NO_MENTIONS,
            ...(preservedFiles.length > 0 ? { files: preservedFiles } : {}),
          },
          { withAuthorPrefix: true },
        );
        first = false;
      } else if (first) {
        await message.reply({ content, allowedMentions: NO_MENTIONS });
        first = false;
      } else {
        await message.channel.send({ content, allowedMentions: NO_MENTIONS });
      }
      converted += 1;

      // 11枚目以降: vxtwitterのギャラリーは10枚までしか出ないため、
      // 残りを添付ファイルで10枚ずつ追加投稿する（X上限20枚なら最大1メッセージ）。
      const { total, chunks } = splitMedia(info?.media ?? []);
      for (let c = 0; c < chunks.length; c += 1) {
        const chunk = chunks[c];
        const start = GALLERY_LIMIT + c * ATTACHMENT_LIMIT + 1;
        const end = start + chunk.length - 1;
        const header = `${start}枚目以降です（${start}〜${end}枚目／全${total}枚）`;

        const files = [];
        const failedUrls = [];
        for (let i = 0; i < chunk.length; i += 1) {
          const media = chunk[i];
          const buffer = await downloadMedia(media).catch(() => null);
          if (buffer) {
            files.push(
              makeAttachment(buffer, {
                name: attachmentName(media, start - 1 + i),
                description: (media.altText ?? '').slice(0, 1024),
                spoiler: post.spoiler || Boolean(info?.sensitive),
              }),
            );
          } else {
            failedUrls.push(media.url);
          }
        }

        if (files.length > 0) {
          await sendAsPoster({
            content: header,
            files,
            allowedMentions: NO_MENTIONS,
          });
          overflowMessages += 1;
        }
        if (failedUrls.length > 0) {
          // ダウンロードできない／容量超過の分は直リンクで落とさない。
          const lines = failedUrls.map((u) => (post.spoiler ? `||${u}||` : u));
          await sendAsPoster({
            content: `${header}（添付できなかった分の直リンク）\n${lines.join('\n')}`,
            allowedMentions: NO_MENTIONS,
          });
          overflowMessages += 1;
        }
      }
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

  return { converted, overflowMessages, deletedOriginal };
}
