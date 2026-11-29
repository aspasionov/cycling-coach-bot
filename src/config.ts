import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_CHAT_ID: z.coerce.number(),
  CLAUDE_MODEL: z.string().default('claude-sonnet-5-5'),
  GARMIN_MCP_COMMAND: z.string().default('uvx'),
  GARMIN_MCP_ARGS: z.string().default('--python 3.12 --from git+https://github.com/Taxuspt/garmin_mcp garmin-mcp'),
  ZWIFT_USERNAME: z.string().optional(),
  ZWIFT_PASSWORD: z.string().optional(),
  TZ: z.string().default('Europe/Kyiv'),
  DB_PATH: z.string().default('data/coach.db'),
  POLL_CRON: z.string().default('*/10 * * * *'),
});

export const config = schema.parse(process.env);

export const garminMcpServer = {
  type: 'stdio' as const,
  command: config.GARMIN_MCP_COMMAND,
  args: config.GARMIN_MCP_ARGS.split(/\s+/).filter(Boolean),
};
