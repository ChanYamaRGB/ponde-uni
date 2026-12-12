import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getStampSongState, setStampSongEnabled } from '../../utils/stamp-song.mjs';

export const data = new SlashCommandBuilder()
  .setName('uni-stamp-song')
  .setDescription('スタンプで楽曲を返信する機能のオンオフ（管理者専用）')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addStringOption(option =>
    option
      .setName('state')
      .setDescription('オン／オフ／現在の状態')
      .setRequired(true)
      .addChoices(
        { name: 'オンにする', value: 'on' },
        { name: 'オフにする', value: 'off' },
        { name: '現在の状態を見る', value: 'status' }
      )
  );

export async function execute(interaction) {
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({
      content: 'このコマンドは管理者だけが使えます。',
      ephemeral: true,
    });
  }

  const state = interaction.options.getString('state');

  try {
    if (state === 'status') {
      const current = await getStampSongState(interaction.client);
      return interaction.reply({
        content: `スタンプ楽曲機能は現在 **${current.enabled ? 'オン' : 'オフ'}** です。実行中の楽曲送信は ${current.activeCount} 件です。`,
        ephemeral: true,
      });
    }

    const result = await setStampSongEnabled(interaction.client, state === 'on');
    const stoppedNote = !result.enabled && result.stoppedCount > 0
      ? `実行中だった楽曲送信 ${result.stoppedCount} 件も停止しました。`
      : '';
    return interaction.reply({
      content: `スタンプ楽曲機能を **${result.enabled ? 'オン' : 'オフ'}** にしました。${stoppedNote}`,
      ephemeral: true,
    });
  } catch (err) {
    console.error('スタンプ楽曲機能のオンオフに失敗しました:', err);
    return interaction.reply({
      content: '設定の保存に失敗しました。しばらくしてからもう一度お試しください。',
      ephemeral: true,
    });
  }
}
