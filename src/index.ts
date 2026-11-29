import { bot, chatId, enqueue } from './bot/telegram.js';
import { COMMANDS, registerCommands } from './bot/commands/index.js';
import { startJobs, pollOnce } from './jobs/index.js';
import { closeGarmin } from './garmin/mcpClient.js';

// single-user bot: ignore everyone else
bot.use(async (ctx, next) => {
  if (ctx.chat?.id !== chatId) return;
  await next();
});
registerCommands(bot);
bot.catch((e) => console.error('[bot]', e.error));

await bot.api.setMyCommands(COMMANDS);
startJobs();
enqueue(pollOnce).catch((e) => console.error('[poll:init]', e));

const stop = async () => {
  await bot.stop();
  await closeGarmin();
  process.exit(0);
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

console.log('coach bot started');
await bot.start({ drop_pending_updates: true });
