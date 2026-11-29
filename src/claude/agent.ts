import { query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { config, garminMcpServer } from '../config.js';
import { coachServer, type RunOutputs } from './coachTools.js';
import { systemPrompt } from './systemPrompt.js';

const READ_ONLY_GARMIN = /^mcp__garmin__(get_|count_|download_activity_file)/;

export interface AgentResult {
  text: string;
  sessionId?: string;
  outputs: RunOutputs;
  costUsd?: number;
}

export async function runAgent(prompt: string, opts: { resume?: string; maxTurns?: number } = {}): Promise<AgentResult> {
  const outputs: RunOutputs = { workouts: [] };
  const q = query({
    prompt,
    options: {
      model: config.CLAUDE_MODEL,
      systemPrompt: systemPrompt(),
      tools: [], // no built-in Claude Code tools (no Bash/files)
      settingSources: [],
      mcpServers: { garmin: garminMcpServer, coach: coachServer(outputs) },
      maxTurns: opts.maxTurns ?? 30,
      resume: opts.resume,
      canUseTool: async (name, input) =>
        name.startsWith('mcp__coach__') || READ_ONLY_GARMIN.test(name)
          ? { behavior: 'allow', updatedInput: input }
          : { behavior: 'deny', message: 'Лише читання Garmin і coach tools' },
    },
  });

  let text = '';
  let sessionId: string | undefined;
  let costUsd: number | undefined;
  for await (const m of q as AsyncIterable<SDKMessage>) {
    if (m.type === 'system' && 'session_id' in m) sessionId = m.session_id;
    if (m.type === 'result') {
      sessionId = m.session_id;
      costUsd = m.total_cost_usd;
      if (m.subtype === 'success') text = m.result;
      else throw new Error(`Claude: ${m.subtype}`);
    }
  }
  return { text: text.trim(), sessionId, outputs, costUsd };
}
