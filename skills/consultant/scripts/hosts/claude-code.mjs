// Claude Code: reads its session transcript and calls models with `claude -p`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLines } from '../conversation.mjs';
import { ALIAS_NAMES, checkPairing, family, isConsultantName } from '../models.mjs';
import { runProcess } from '../process.mjs';

export const maxInputBytes = 9.5 * 1024 * 1024; // `claude -p` rejects more than 10MB.

// The API accepts smaller images only when a request has more than 20 of them.
const MAX_IMAGES = 20;
const MAX_IMAGE_CHARS = 5 * 1024 * 1024;

const configDir = (env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
export const configFile = (env) => join(configDir(env), 'consultant.json');

// A subagent has its own transcript, in a folder named after the session.
export function findTranscript(env, agentId) {
  const projects = join(configDir(env), 'projects');
  const sessionId = env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId || !existsSync(projects)) return null;
  if (agentId && !/^[\w-]+$/.test(agentId)) return null;
  const name = agentId ? join(sessionId, 'subagents', `agent-${agentId}.jsonl`) : `${sessionId}.jsonl`;
  for (const dir of readdirSync(projects)) {
    const file = join(projects, dir, name);
    if (existsSync(file)) return file;
  }
  return null;
}

export function parseTranscript(text) {
  const entries = activeEntries(parseLines(text));
  const last = entries.findLast(
    (e) => e.type === 'assistant' && e.message?.model?.startsWith('claude-'));
  const images = [];
  return {
    items: [...systemItems(entries), ...toItems(entries, images)],
    images: latestImages(images),
    mainModel: last?.message.model ?? null,
  };
}

// The newest images matter most, so older ones are dropped first.
function latestImages(images) {
  let chars = 0;
  const start = images.findLastIndex((image, i) =>
    images.length - i > MAX_IMAGES || (chars += image.data.length) > MAX_IMAGE_CHARS);
  return images.slice(start + 1);
}

// Claude Code records the system prompt and the tools it sent. Only the start of
// each tool description is kept, because the full definitions can exceed 100KB.
function systemItems(entries) {
  const snapshots = entries.map((e) => e.attachment).filter((a) => a?.type === 'prompt_snapshot');
  const prompt = snapshots.findLast((s) => Array.isArray(s.systemPrompt))?.systemPrompt
    .filter((part) => typeof part === 'string').join('\n').trim();
  const tools = snapshots.findLast((s) => Array.isArray(s.tools))?.tools
    .filter((t) => t?.name)
    .map((t) => `- ${t.name}: ${String(t.description ?? '').trim().split('\n')[0].slice(0, 200)}`)
    .join('\n');
  return [
    prompt && { kind: 'system', text: prompt },
    tools && { kind: 'tools', text: tools },
  ].filter(Boolean);
}

const isMessage = (e) => e.type === 'user' || e.type === 'assistant';
const blocksOf = (e) =>
  Array.isArray(e.message?.content) ? e.message.content : [];

// The file keeps rewound branches and pre-compaction history. Walking parent
// links back from the newest message yields only what the main model sees: a
// compaction boundary has no parent, so the walk stops there.
function activeEntries(entries) {
  // Every entry in a subagent's own file is a sidechain entry.
  const ownFile = entries.every((e) => !e.uuid || e.isSidechain);
  const main = entries.filter((e) => e.uuid && (ownFile || !e.isSidechain));
  const byId = new Map(main.map((e) => [e.uuid, e]));
  const keep = new Set();
  let current = main.findLast(isMessage);
  while (current && !keep.has(current.uuid)) {
    keep.add(current.uuid);
    current = byId.get(current.parentUuid);
  }

  // Parallel tool calls fork the chain, so the walk misses sibling results.
  const messageIds = new Set();
  for (const e of main) {
    if (keep.has(e.uuid) && e.type === 'assistant') messageIds.add(e.message.id);
  }
  const toolIds = new Set();
  for (const e of main) {
    if (e.type !== 'assistant') continue;
    if (e.message.id && messageIds.has(e.message.id)) keep.add(e.uuid);
    if (!keep.has(e.uuid)) continue;
    for (const b of blocksOf(e)) if (b.type === 'tool_use') toolIds.add(b.id);
  }
  for (const e of main) {
    if (blocksOf(e).some((b) => b.type === 'tool_result' && toolIds.has(b.tool_use_id))) {
      keep.add(e.uuid);
    }
  }
  return main.filter((e) => keep.has(e.uuid));
}

// Stands in for a block that is not text. Images are collected and numbered.
function placeholder(block, images) {
  const { type, media_type: mediaType, data } = block.source ?? {};
  if (block.type !== 'image' || type !== 'base64' || !data) return `[${block.type} omitted]`;
  const number = images.length + 1;
  images.push({ number, mediaType, data });
  return `[image ${number}]`;
}

function contentText(content, images) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b.type === 'text' ? b.text : placeholder(b, images))).join('\n');
}

function toItems(entries, images) {
  const items = [];
  for (const e of entries) {
    if (e.type === 'attachment') {
      const text = contentText(e.rendered?.flatMap?.((m) =>
        typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content ?? []), images);
      if (text) items.push({ kind: 'context', text });
      continue;
    }
    if (!isMessage(e)) continue;
    const kind = e.isMeta ? 'context' : e.type;
    if (typeof e.message.content === 'string') {
      items.push({ kind, text: e.message.content });
      continue;
    }
    for (const b of blocksOf(e)) {
      if (b.type === 'text') {
        items.push({ kind, text: b.text });
      } else if (b.type === 'tool_use') {
        items.push({ kind: 'call', id: b.id, name: b.name, input: b.input });
      } else if (b.type === 'tool_result') {
        items.push({ kind: 'result', id: b.tool_use_id, text: contentText(b.content, images), error: b.is_error });
      } else if (!b.type.includes('thinking')) {
        items.push({ kind, text: placeholder(b, images) });
      }
    }
  }
  return items;
}

// One `stream-json` user message: the transcript, then the images it refers to.
export function userMessage(input, images = []) {
  const content = [
    { type: 'text', text: input },
    ...images.flatMap(({ number, mediaType, data }) => [
      { type: 'text', text: `Image ${number} from the transcript:` },
      { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
    ]),
  ];
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
}

export async function run({ model, promptFile, input, images, env, timeout }) {
  const args = [
    '-p', '--model', model,
    '--system-prompt-file', promptFile,
    '--tools', '', '--strict-mcp-config', '--safe-mode',
    '--no-session-persistence', '--verbose',
    '--input-format', 'stream-json', '--output-format', 'stream-json',
  ];
  const { stdout, stderr, timedOut } = await runProcess(env.CLAUDE_CODE_EXECPATH || 'claude', args, {
    input: userMessage(input, images),
    timeout,
    cwd: tmpdir(),
    env: {
      ...env,
      CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1',
      // Consults never share a cached prefix, so a cache write is pure cost.
      DISABLE_PROMPT_CACHING: '1',
    },
  });
  if (timedOut) return { error: 'execution_time_exceeded', detail: '' };
  const result = parseLines(stdout).findLast((e) => e.type === 'result');
  return result
    ? interpret(result, model)
    : { error: 'unavailable', detail: (stderr || stdout).trim().slice(0, 500) };
}

// Maps a `claude -p` result to the error codes the built-in advisor reported.
export function interpret(result, requested) {
  const text = String(result.result ?? '').trim();
  if (result.stop_reason === 'refusal') return { declined: true, detail: text };
  if (result.is_error || !text) {
    const byStatus = { 404: 'model_not_found', 413: 'prompt_too_long', 429: 'too_many_requests', 529: 'overloaded' };
    const error = /prompt is too long/i.test(text)
      ? 'prompt_too_long'
      : byStatus[result.api_error_status] ?? 'unavailable';
    return { error, detail: text };
  }
  // When an `availableModels` setting blocks the model, `claude -p` answers with
  // another one and reports no error.
  const names = Object.keys(result.modelUsage ?? {});
  if (family(requested) && names.length && names.every((n) => family(n) && family(n) !== family(requested))) {
    return {
      error: 'model_not_allowed',
      detail: `Claude Code used ${names.join(', ')} instead of ${requested}. An availableModels setting probably excludes ${requested}. The user can pick an allowed model with /consultant.`,
    };
  }
  const used = Object.values(result.modelUsage ?? {});
  const sum = (key) => used.reduce((total, u) => total + (u[key] ?? 0), 0);
  return {
    advice: text,
    model: names.join(', '),
    usage: {
      input: sum('inputTokens') + sum('cacheReadInputTokens') + sum('cacheCreationInputTokens'),
      output: sum('outputTokens'),
    },
    cost: result.total_cost_usd,
  };
}

export async function acceptedModels() {
  return `${ALIAS_NAMES.join(', ')}, a full model ID, or off`;
}

export async function checkModel(model) {
  return isConsultantName(model);
}

export const modelNote = (model) =>
  /fable|mythos/.test(model)
    ? 'On some plans this model bills to usage credits, and the skill\'s calls are billed without a consent prompt.'
    : '';

const subagentNote = (id) => `You are a subagent with the ID ${id}. Without that ID the consultant would review the main conversation instead of yours. If you have the Skill tool, use the argument \`consult --agent ${id}\` wherever the text above says \`consult\`. Otherwise, continue without the consultant.`;

// `input` is what Claude Code passes to the hook that runs this.
export function formatGuidance(text, input = {}, model = null) {
  if (!text) return '';
  if (input.hook_event_name !== 'SubagentStart') {
    if (checkPairing(input.model, model) !== 'too-weak') return text;
    // Keep the guidance: the user may switch the main model later.
    return JSON.stringify({
      systemMessage: `The consultant ${model} is less capable than the main model ${input.model}, so it is inactive. Pick another with /consultant, or switch with /model.`,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
    });
  }
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SubagentStart',
      additionalContext: `${text}\n\n${subagentNote(input.agent_id)}`,
    },
  });
}
