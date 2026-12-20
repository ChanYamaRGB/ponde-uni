// muse-voice のスラッシュコマンド定義。
// ギルドコマンドとして登録するため、反映は即時。
// 従来の !muse- 形式も互換のため残す。

export const SLASH_COMMANDS = [
  {
    name: "muse-join",
    description: "いま入っているボイスチャンネルへ参加します",
  },
  {
    name: "muse-leave",
    description: "ボイスチャンネルから退出します",
  },
  {
    name: "muse-say",
    description: "文章を読み上げます",
    options: [
      {
        name: "text",
        description: "読み上げる文章",
        type: 3, // STRING
        required: true,
      },
    ],
  },
  {
    name: "muse-voice",
    description: "読み上げの声を切り替えます",
    options: [
      {
        name: "voice",
        description: "声の種類",
        type: 3, // STRING
        required: true,
        choices: [
          { name: "mio", value: "mio" },
          { name: "yamato", value: "yamato" },
        ],
      },
    ],
  },
  {
    name: "muse-ping",
    description: "muse-voiceが動いているか確認します",
  },
];

export const SLASH_COMMAND_NAMES = new Set(SLASH_COMMANDS.map((c) => c.name));
