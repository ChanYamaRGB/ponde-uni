// muse-voice 同居クライアントのモックテスト（Discord接続なし）。
// 実行: node muse-voice/mock-test.mjs
import assert from "node:assert/strict";
import { discordPcmTo16kMono, encodeWav, rmsInt16 } from "./audio.mjs";
import { TYPES, decodeMessage, encodeMessage, newId } from "./protocol.mjs";
import { SLASH_COMMANDS, SLASH_COMMAND_NAMES } from "./commands.mjs";

// スラッシュコマンド定義: 5件そろい、名前と選択肢が正しい
assert.deepEqual(
  [...SLASH_COMMAND_NAMES].sort(),
  ["muse-join", "muse-leave", "muse-ping", "muse-say", "muse-voice"],
);
for (const command of SLASH_COMMANDS) {
  assert.match(command.name, /^[a-z-]{1,32}$/);
  assert.ok(command.description.length > 0);
}
const voiceCommand = SLASH_COMMANDS.find((c) => c.name === "muse-voice");
assert.deepEqual(
  voiceCommand.options[0].choices.map((c) => c.value),
  ["mio", "yamato"],
);
const sayCommand = SLASH_COMMANDS.find((c) => c.name === "muse-say");
assert.equal(sayCommand.options[0].name, "text");
assert.equal(sayCommand.options[0].required, true);

// プロトコル: エンコードとデコードが往復する
const utterance = {
  type: TYPES.utterance,
  id: newId("utt"),
  userId: "123",
  userName: "yy",
  voice: "mio",
  seconds: 3.2,
};
assert.deepEqual(decodeMessage(encodeMessage(utterance)), utterance);
assert.equal(decodeMessage("ただの文章"), null);
assert.equal(decodeMessage('{"type":"schedule-image-posted"}'), null);
assert.equal(decodeMessage("{壊れたJSON"), null);
assert.equal(decodeMessage(null), null);

// 音声変換: 48kHzステレオ1秒 -> 16kHzモノラル16000サンプル
const pcm = Buffer.alloc(48_000 * 4);
for (let i = 0; i < 48_000; i++) {
  pcm.writeInt16LE(10_000, i * 4);
  pcm.writeInt16LE(10_000, i * 4 + 2);
}
const samples = discordPcmTo16kMono(pcm);
assert.equal(samples.length, 16_000);
assert.equal(samples[100], 10_000);
assert.ok(rmsInt16(samples) > 0.3);
assert.equal(rmsInt16(new Int16Array(100)), 0);

// WAV: ヘッダと長さ
const wav = encodeWav(samples, 16_000);
assert.equal(wav.toString("ascii", 0, 4), "RIFF");
assert.equal(wav.toString("ascii", 8, 12), "WAVE");
assert.equal(wav.readUInt32LE(24), 16_000);
assert.equal(wav.length, 44 + 16_000 * 2);

// トークン未設定なら起動をスキップする（他クライアントに影響しない）
delete process.env.MUSE_VOICE_TOKEN;
const { default: startMuseVoice } = await import("./start.mjs");
assert.equal(await startMuseVoice(), null);

console.log("muse-voice mock test: all passed");
