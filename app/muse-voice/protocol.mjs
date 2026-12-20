// muse-voice の受け渡しプロトコル。
//
// MuseのVMからはDiscord通話のUDPが出られないため、通話の「耳と口」は
// この同居クライアント（Koyeb）が担い、文字起こし・返答・音声合成は
// Muse側（VM）が担う。受け渡しは専用の非公開テキストチャンネル
// （MUSE_VOICE_DB_CHANNEL_ID）へのJSON本文＋音声ファイル添付で行う。
//
// - muse-voice-utterance : bot -> Muse。発話のwav（16kHzモノラル）添付
// - muse-voice-say-request : bot -> Muse。!muse-say の読み上げ依頼
// - muse-voice-event : bot -> Muse。joined などの出来事
// - muse-voice-reply : Muse -> bot。返答のwav添付。再生後に両メッセージを消す
// - muse-voice-control : Muse -> bot。join / leave の指示
//
// どちらの投稿も同じbotアカウント名義になるため、typeで向きを判別する。

export const TYPES = {
  utterance: "muse-voice-utterance",
  sayRequest: "muse-voice-say-request",
  event: "muse-voice-event",
  reply: "muse-voice-reply",
  control: "muse-voice-control",
};

export function encodeMessage(payload) {
  return JSON.stringify(payload);
}

/** dbチャンネルのメッセージ本文をプロトコルとして読む。違えばnull。 */
export function decodeMessage(content) {
  if (typeof content !== "string" || !content.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed.type !== "string") return null;
    if (!parsed.type.startsWith("muse-voice-")) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function newId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
