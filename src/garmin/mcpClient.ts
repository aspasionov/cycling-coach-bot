import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { garminMcpServer } from '../config.js';

/** Direct (no-LLM) access to garmin_mcp tools. One long-lived process, reconnects on failure. */
let client: Client | null = null;
let connecting: Promise<Client> | null = null;

async function connect(): Promise<Client> {
  const c = new Client({ name: 'coach-bot', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: garminMcpServer.command,
    args: garminMcpServer.args,
    env: process.env as Record<string, string>,
    stderr: 'inherit',
  });
  transport.onclose = () => {
    client = null;
  };
  await c.connect(transport);
  return c;
}

async function getClient(): Promise<Client> {
  if (client) return client;
  connecting ??= connect().finally(() => (connecting = null));
  client = await connecting;
  return client;
}

export async function callGarmin<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const c = await getClient();
  const res = await c.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
  const content = res.content as { type: string; text?: string }[];
  const text = content.find((p) => p.type === 'text')?.text ?? '';
  if (res.isError) throw new Error(`garmin ${name}: ${text}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

export async function closeGarmin() {
  await client?.close();
  client = null;
}
