'use strict';

const VERSION = '1.0.0';
const GUILD_ID = '1414144979504205845';
const REPORT_CHANNEL_ID = '1575592189029785640';
const LOG_CHANNEL_ID = '1575592242725265549';
const STATUS = {
  completed: 'Завершена',
  partial: 'Завершена с ограничениями',
  cancelled: 'Остановлена'
};

// Only aggregate counts and a fixed status are accepted. No scan files,
// player names, local paths, IPs, raw evidence, or device identifiers.
function buildReport({ modules, matches, review, status }) {
  for (const n of [modules, matches, review]) {
    if (!Number.isInteger(n) || n < 0 || n > 100000) {
      throw new Error('Invalid report count');
    }
  }
  if (!Object.hasOwn(STATUS, status)) throw new Error('Invalid report status');
  return {
    title: 'ETERNALIS PHANTOM · Отчёт',
    description: 'Сводка проверки, опубликованная вручную. Совпадения не доказывают использование читов.',
    color: status === 'completed' ? 0x37b8ae : 0xd9a85d,
    fields: [
      { name: 'Статус', value: STATUS[status], inline: false },
      { name: 'Модулей проверено', value: String(modules), inline: true },
      { name: 'Совпадений', value: String(matches), inline: true },
      { name: 'Для ручной проверки', value: String(review), inline: true }
    ],
    footer: { text: 'ETERNALIS Reports v' + VERSION + ' · © 2026 edgars009p' },
    timestamp: new Date().toISOString()
  };
}

async function main() {
  const {
    Client, GatewayIntentBits, Events, SlashCommandBuilder,
    PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ComponentType, MessageFlags
  } = require('discord.js');
  const token = process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN ||
    process.env.BOT_TOKEN || process.env.TOKEN;
  if (!token) {
    console.error('[ETERNALIS] Missing Discord token environment variable.');
    process.exitCode = 1;
    return;
  }
  const reporterRole = process.env.REPORTER_ROLE_ID || '';
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const safeMentions = { parse: [] };
  const commands = [
    new SlashCommandBuilder().setName('status').setDescription('Проверить состояние бота'),
    new SlashCommandBuilder().setName('help').setDescription('Список команд ETERNALIS Reports'),
    new SlashCommandBuilder().setName('version').setDescription('Версия бота'),
    new SlashCommandBuilder().setName('report').setDescription('Подготовить обезличенную сводку проверки')
      .addIntegerOption(o => o.setName('modules').setDescription('Количество проверенных модулей').setRequired(true).setMinValue(0).setMaxValue(100000))
      .addIntegerOption(o => o.setName('matches').setDescription('Количество совпадений').setRequired(true).setMinValue(0).setMaxValue(100000))
      .addIntegerOption(o => o.setName('review').setDescription('Количество находок для ручной проверки').setRequired(true).setMinValue(0).setMaxValue(100000))
      .addStringOption(o => o.setName('status').setDescription('Состояние проверки').setRequired(true).addChoices(
        { name: 'Завершена', value: 'completed' },
        { name: 'С ограничениями', value: 'partial' },
        { name: 'Остановлена', value: 'cancelled' }
      ))
  ].map(c => c.toJSON());

  async function privateChannel(id) {
    const channel = await client.channels.fetch(id, { force: true });
    if (!channel || channel.guildId !== GUILD_ID || typeof channel.send !== 'function' ||
        !channel.guild || typeof channel.permissionsFor !== 'function') {
      throw new Error('Channel unavailable');
    }
    const everyone = channel.permissionsFor(channel.guild.roles.everyone);
    if (!everyone || everyone.has(PermissionFlagsBits.ViewChannel)) {
      throw new Error('Channel is not private');
    }
    return channel;
  }

  async function log(text) {
    // Callers supply fixed technical messages only, never raw errors or reports.
    try {
      const channel = await privateChannel(LOG_CHANNEL_ID);
      await channel.send({ content: '[ETERNALIS] ' + text, allowedMentions: safeMentions });
    } catch {
      console.warn('[ETERNALIS] Technical log channel unavailable or not private.');
    }
  }

  function canPublish(i) {
    if (i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
    const roles = i.member?.roles;
    return Boolean(reporterRole && (Array.isArray(roles) ? roles.includes(reporterRole) : roles?.cache?.has(reporterRole)));
  }

  async function handleReport(i) {
    if (i.channelId !== REPORT_CHANNEL_ID || !canPublish(i)) {
      await i.reply({ content: 'Команда доступна уполномоченным проверяющим только в закрытом канале отчётов.', flags: MessageFlags.Ephemeral });
      return;
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await privateChannel(REPORT_CHANNEL_ID);
    } catch {
      await i.editReply('Канал отчётов недоступен или открыт для @everyone. Проверь его права.');
      return;
    }
    const report = buildReport({
      modules: i.options.getInteger('modules', true),
      matches: i.options.getInteger('matches', true),
      review: i.options.getInteger('review', true),
      status: i.options.getString('status', true)
    });
    const confirmId = 'confirm-' + i.id;
    const cancelId = 'cancel-' + i.id;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(confirmId).setLabel('Опубликовать').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(cancelId).setLabel('Отмена').setStyle(ButtonStyle.Secondary)
    );
    const message = await i.editReply({ content: 'Предпросмотр. Проверь сводку и подтверди публикацию в течение 60 секунд.', embeds: [report], components: [row] });
    let click;
    try {
      click = await message.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: b => b.user.id === i.user.id && [confirmId, cancelId].includes(b.customId),
        time: 60000
      });
    } catch {
      await i.editReply({ content: 'Время подтверждения истекло. Отчёт не отправлен.', embeds: [], components: [] });
      return;
    }
    await click.deferUpdate();
    if (click.customId === cancelId) {
      await i.editReply({ content: 'Публикация отменена.', embeds: [], components: [] });
      return;
    }
    if (!canPublish(click)) {
      await i.editReply({ content: 'Нет разрешения на публикацию.', embeds: [], components: [] });
      return;
    }
    try {
      const channel = await privateChannel(REPORT_CHANNEL_ID);
      await channel.send({ embeds: [report], allowedMentions: safeMentions });
    } catch {
      await i.editReply({ content: 'Не удалось опубликовать отчёт. Проверь права бота и приватность канала.', embeds: [], components: [] });
      await log('Ошибка публикации сводки.');
      return;
    }
    await i.editReply({ content: 'Сводка опубликована.', embeds: [], components: [] });
  }

  client.once(Events.ClientReady, async ready => {
    console.log('[ETERNALIS] Connected to Discord.');
    try {
      // Guild-specific commands, no global registration.
      await ready.application.commands.set(commands, GUILD_ID);
      console.log('[ETERNALIS] Guild commands registered.');
      await log('Бот запущен. Версия ' + VERSION + '.');
    } catch {
      console.error('[ETERNALIS] Cannot register guild commands. Check installation and guild ID.');
    }
  });

  client.on(Events.InteractionCreate, async i => {
    if (!i.isChatInputCommand() || i.guildId !== GUILD_ID) return;
    try {
      if (i.commandName === 'report') return await handleReport(i);
      const responses = {
        status: 'ETERNALIS Reports онлайн. Публикация сводок вручную.',
        help: '/status — состояние\n/version — версия бота\n/report — обезличенная сводка с предпросмотром и подтверждением\n/help — помощь',
        version: 'ETERNALIS Reports v' + VERSION + ' · © 2026 edgars009p'
      };
      if (Object.hasOwn(responses, i.commandName)) {
        await i.reply({ content: responses[i.commandName], flags: MessageFlags.Ephemeral });
      }
    } catch {
      console.error('[ETERNALIS] Interaction failed.');
      try {
        if (i.deferred || i.replied) await i.editReply({ content: 'Не удалось выполнить команду.', embeds: [], components: [] });
        else await i.reply({ content: 'Не удалось выполнить команду.', flags: MessageFlags.Ephemeral });
      } catch { /* Do not log interaction contents. */ }
      await log('Ошибка выполнения команды.');
    }
  });
  client.on(Events.Error, () => console.error('[ETERNALIS] Discord client error.'));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { client.destroy(); process.exit(0); });
  }
  try { await client.login(token); }
  catch { console.error('[ETERNALIS] Login failed. Check token and Discord connection.'); client.destroy(); process.exitCode = 1; }
}

module.exports = { buildReport };
if (require.main === module) main().catch(() => {
  console.error('[ETERNALIS] Startup failed. Check dependencies and configuration.');
  process.exitCode = 1;
});
