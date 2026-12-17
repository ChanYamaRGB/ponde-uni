// Fluxer版!uni-teamcourse。
// Fluxerにはボタン・モーダル・セレクトが無いため、検索と一括指定で作る。
// 完成テキストはDiscord版と同じ形式。

import songsData from "../utils/DB/songs.mjs";

const allSongs = Object.values(songsData).flat();
const DIFFICULTIES = ["EXPERT", "MASTER", "ULTIMA"];
const LIFE_VALUES = [1, 2, 3, 5, 8, 10, 20, 30, 50, 80, 100, 200, 300, 500];
const RULE_TYPES = ["MISS", "ATTACK", "JUSTICE"];

export const TEAMCOURSE_USAGE = [
"使い方:",
"`!uni-teamcourse 検索 キーワード` 楽曲を検索します（最大25件）",
"`!uni-teamcourse コース名 | 曲1 EXPERT | 曲2 MASTER | 曲3 ULTIMA | LIFE 10 MISS`",
"　曲名は正式名称で指定してください（検索で確認できます）。",
`　LIFEは ${LIFE_VALUES.join(" / ")}、条件は MISS / ATTACK / JUSTICE です。`,
].join("\n");

export function searchSongs(keyword, limit = 25) {
const needle = String(keyword?? "").toLowerCase();
if (!needle) return [];
return allSongs.filter((song) => song.toLowerCase().includes(needle)).slice(0, limit);
}

export function parseTeamCourse(input) {
const parts = String(input?? "").split("|").map((part) => part.trim());
if (parts.length!== 5 || parts.some((part) =>!part)) {
return { error: TEAMCOURSE_USAGE};
}
const [courseName,...rest] = parts;
const rulePart = rest[3];
const ruleMatch = rulePart.match(/^LIFE\s+(\d+)\s+(MISS|ATTACK|JUSTICE)$/i);
if (!ruleMatch) return { error: TEAMCOURSE_USAGE};
const life = Number(ruleMatch[1]);
const type = ruleMatch[2].toUpperCase();
if (!LIFE_VALUES.includes(life)) {
return { error: `LIFEは ${LIFE_VALUES.join(" / ")} のいずれかを指定してください。`};
}

const songs = [];
for (const part of rest.slice(0, 3)) {
const match = part.match(/^(.*?)[\s［\[]*(EXPERT|MASTER|ULTIMA)[］\]]*$/i);
if (!match) {
return { error: `難易度（EXPERT / MASTER / ULTIMA）を付けてください: ${part}`};
}
const name = match[1].trim();
const diff = match[2].toUpperCase();
if (!DIFFICULTIES.includes(diff)) return { error: TEAMCOURSE_USAGE};
const exact = allSongs.find((song) => song === name);
if (!exact) {
const candidates = searchSongs(name, 5);
const hint = candidates.length
? `\n候補: ${candidates.join(" / ")}`
: "";
return { error: `楽曲「${name}」が見つかりませんでした。正式名称で指定してください。${hint}`};
}
songs.push({ name: exact, diff});
}

return { courseName, songs, rule: { life: String(life), type}};
}

export function formatTeamCourse(course, authorName) {
const { courseName, songs, rule} = course;
return (
`『コース名：${courseName}』\n\n` +
`作成者：${authorName}\n\n` +
`\n` +
`１．${songs[0].name}［${songs[0].diff}］\n` +
`２．${songs[1].name}［${songs[1].diff}］\n` +
`３．${songs[2].name}［${songs[2].diff}］\n\n` +
`\n` +
`LIFE:［${rule.life}］\n` +
`RULE:［${rule.type}］で LIFE -1`
);
}

export async function handleTeamCourseCommand(message, args, { reply}) {
const raw = message.content.replace(/^!uni-teamcourse\s*/i, "");
if (!raw.trim()) {
await reply(message, TEAMCOURSE_USAGE);
return true;
}

const searchMatch = raw.match(/^(?:検索|search)\s+(.+)$/is);
if (searchMatch) {
const keyword = searchMatch[1].trim();
const results = searchSongs(keyword);
if (results.length === 0) {
await reply(message, `「${keyword}」を含む楽曲が見つかりませんでした。`);
} else {
await reply(
message,
`「${keyword}」の検索結果（${results.length}件）:\n` +
results.map((song) => `・${song}`).join("\n"),
);
}
return true;
}

const parsed = parseTeamCourse(raw);
if (parsed.error) {
await reply(message, parsed.error);
return true;
}
const authorName =
message.member?.displayName?? message.author?.globalName?? message.author?.username?? "";
await reply(message, `\`\`\`\n${formatTeamCourse(parsed, authorName)}\n\`\`\``);
return true;
}
