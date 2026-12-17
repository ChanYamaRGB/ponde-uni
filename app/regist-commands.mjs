import fs from 'fs';
import path from 'path';
import { REST, Routes } from 'discord.js';
import { getAllowedGuildId } from './utils/guild-guard.mjs';

const foldersPath = path.join(process.cwd(), 'commands');
const commandFolders = fs.readdirSync(foldersPath);

export default async (guildId = getAllowedGuildId()) => {
  // 呼び出しのたびに作り直す（モジュール直下に貯めると再呼び出しで重複するため）
  const commands = [];

  for (const folder of commandFolders) {
    const commandsPath = path.join(foldersPath, folder);
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.mjs'));
    for (const file of commandFiles) {
      // カスタムプロフィール機能は一旦保留（2026-12-18）。登録もしない。
      // 再開時はこのスキップを外すだけでよい。
      if (file === 'uni-profile.mjs') continue;
      const filePath = path.join(commandsPath, file);
      const module = await import(filePath);
      // data が無いファイルは全体を落とさずスキップする（main.mjs 側と挙動を揃える）
      if (!module.data || typeof module.data.toJSON !== 'function') {
        console.error(`[警告] ${file} の登録をスキップしました (export const data がありません)`);
        continue;
      }
      commands.push(module.data.toJSON());
    }
  }

  const rest = new REST().setToken(process.env.TOKEN);

  try {
    console.log(`[INIT] ${commands.length}つのスラッシュコマンドを更新します。`);

    if (guildId) {
      // 専用サーバー限定のギルドコマンドとして登録する。
      // 他のサーバーやDMではコマンド自体が表示されなくなる。
      await rest.put(
        Routes.applicationGuildCommands(process.env.APPLICATION_ID, guildId),
        { body: commands },
      );

      // 以前登録したグローバルコマンドを消す（他サーバーに残らないように）。
      await rest.put(
        Routes.applicationCommands(process.env.APPLICATION_ID),
        { body: [] },
      );
    } else {
      // 対象サーバー未判定（起動直後）の間は従来どおりグローバル登録し、
      // 判定後にギルド限定へ切り替える。
      await rest.put(
        Routes.applicationCommands(process.env.APPLICATION_ID),
        { body: commands },
      );
    }

    console.log(`[INIT] ${commands.length}つのスラッシュコマンドを更新しました。`);
  } catch (error) {
    console.error(error);
  }
};
