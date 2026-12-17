import aa from './messageCreate/aa.mjs';
// カスタムプロフィール機能は一旦保留（2026-12-18）。活動記録も止める。
// import { trackMessage } from '../utils/profile-store.mjs';
import { isAllowedGuild } from '../utils/guild-guard.mjs';
import { handleStampSongMessage } from '../utils/stamp-song.mjs';
import { handleScheduleImageMessage, isScheduleImageRequestMessage } from '../utils/schedule-image-post.mjs';

// ▼ 新しく作る「スタンプID取得用チャンネル」のIDをここに入力 ▼
const STICKER_LOG_CHANNEL_ID = '1558826186145275926';

export default async function(message) {
  // 専用サーバー以外（他サーバー・DM）のメッセージは一切処理しない。
  if (!isAllowedGuild(message.guildId)) return;

  // スケジュール画像の投稿依頼（Webhook経由）は、bot投稿として除外せず
  // ponde-uni本体がembed投稿する。それ以外の処理には流さない。
  if (isScheduleImageRequestMessage(message)) {
    await handleScheduleImageMessage(message);
    return;
  }

  // プロフィールカード用の活動記録（レベル・最終プレイ）は保留中。
  // 再開時は上のimportとこの呼び出しのコメントを外す。
  // await trackMessage(message);

  await aa(message);
  if (message.author.bot) return;

  // ==========================================
  // 1. スタンプID取得用チャンネルの処理
  // ==========================================
  if (message.channel.id === STICKER_LOG_CHANNEL_ID) {
    if (message.stickers.size > 0) {
      const stickerId = message.stickers.first().id;
      const stickerName = message.stickers.first().name;
      
      await message.reply(`スタンプ「${stickerName}」のID:\n\`${stickerId}\``);
    }
    return; // 取得用チャンネルでの処理はここで終了
  }

  // ==========================================
  // 2. スタンプ楽曲機能の処理
  // （対象チャンネル・全体オンオフの判定は stamp-song.mjs 側）
  // ==========================================
  await handleStampSongMessage(message);

  // 他のメッセージ処理がある場合はこの下に追加
}
