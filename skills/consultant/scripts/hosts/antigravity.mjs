// Google Antigravity: reads its conversation log and calls models with `agy`.
// See https://antigravity.google/docs/hooks and /docs/cli/headless.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLines } from '../conversation.mjs';
import { runProcess } from '../process.mjs';

// About 400,000 tokens. Gemini models in Antigravity take up to 512,000.
export const maxInputBytes = 1.5 * 1024 * 1024;

const AGENT = 'consultant-reviewer';
const DATA_DIRS = ['antigravity', 'antigravity-cli', 'antigravity-ide'];

// The tests set CONSULTANT_GEMINI_DIR to stay out of the real folder.
const geminiDir = (env) => env.CONSULTANT_GEMINI_DIR || join(homedir(), '.gemini');

export const detect = (env) => Boolean(env.ANTIGRAVITY_CONVERSATION_ID);

export const configFile = (env) => join(geminiDir(env), 'consultant.json');

export function findTranscript(env) {
  const id = env.ANTIGRAVITY_CONVERSATION_ID;
  // Hooks get the conversation ID but not the data folder, which differs
  // between the app, the CLI, and the IDE.
  const dataDirs = env.ANTIGRAVITY_APP_DATA_DIR
    ? [env.ANTIGRAVITY_APP_DATA_DIR]
    : DATA_DIRS.map((d) => join(geminiDir(env), d));
  for (const dir of dataDirs) {
    // transcript.jsonl, next to this file, has long fields cut.
    const file = join(dir, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl');
    if (existsSync(file)) return file;
  }
  return null;
}

// Rewinding a conversation appends steps that start again from an earlier
// index, so later steps replace everything from that index on.
function activeSteps(steps) {
  const active = [];
  for (const step of steps) {
    while (active.length && active.at(-1).step_index >= step.step_index) active.pop();
    active.push(step);
  }
  // A checkpoint summarizes the steps before it, which the main model no longer sees.
  const checkpoint = active.findLastIndex((s) => s.type === 'CHECKPOINT');
  return checkpoint === -1 ? active : active.slice(checkpoint);
}

export function parseTranscript(text) {
  const steps = activeSteps(parseLines(text));
  const items = [];
  // Results carry no call ID. They follow their calls in the same order.
  let pending = [];
  // A slow command moves to the background. Its output then arrives later, in a
  // system message that names the task.
  const tasks = new Map();
  for (const step of steps) {
    const content = step.content ?? '';
    const finished = step.type === 'SYSTEM_MESSAGE' && /Task id "([^"]+)" finished with result:/.exec(content);
    if (finished && tasks.has(finished[1])) {
      items.push({ kind: 'result', id: tasks.get(finished[1]), text: content });
    } else if (step.type === 'USER_INPUT') {
      items.push({ kind: 'user', text: content });
    } else if (step.type === 'PLANNER_RESPONSE') {
      if (content) items.push({ kind: 'assistant', text: content });
      pending = (step.tool_calls ?? []).map((call, i) => ({
        kind: 'call', id: `${step.step_index}.${i}`, name: call.name, input: call.args,
      }));
      items.push(...pending);
    } else if (step.source === 'MODEL') {
      const id = pending.shift()?.id;
      const task = /running as a background task with task id: (\S+)/.exec(content);
      if (task) tasks.set(task[1], id);
      const media = (step.media ?? []).map((m) => `\n[${m.mime_type} omitted]`).join('');
      items.push({
        kind: 'result',
        id,
        text: `${step.error ? `${step.error}\n` : ''}${content}${media}`,
        error: step.status === 'ERROR' || Boolean(step.exit_code),
      });
    } else if (content) {
      items.push({ kind: 'context', text: content });
    }
  }
  return { items, mainModel: steps.findLast((s) => s.model)?.model ?? null };
}

function executable(env) {
  const name = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const current = env.ANTIGRAVITY_AGENTAPI_EXE;
  if (current && /[\\/]agy(\.exe)?$/i.test(current)) return current;
  const bundled = join(geminiDir(env), 'bin', name);
  return existsSync(bundled) ? bundled : name;
}

// The new process must not mistake itself for part of the current conversation.
function childEnv(env) {
  const own = Object.entries(env).filter(([key]) => !key.startsWith('ANTIGRAVITY_'));
  return { ...Object.fromEntries(own), CONSULTANT_CHILD: '1' };
}

export async function run({ model, promptFile, input, env, timeout, exec = runProcess }) {
  // `agy` has no flag for a system prompt or for turning tools off. A custom
  // agent does both, and a temporary workspace keeps it out of the user's list.
  const workspace = mkdtempSync(join(tmpdir(), 'consultant-'));
  try {
    const agents = join(workspace, '.agents', 'agents');
    mkdirSync(agents, { recursive: true });
    writeFileSync(join(agents, `${AGENT}.md`), `---
name: ${AGENT}
description: Reviews a conversation and gives advice.
tools: []
subagent: false
inheritMcp: false
inheritCustomizations: false
excludeDefaultComponents: true
---

${readFileSync(promptFile, 'utf8')}`);
    const args = [
      '--agent', AGENT, '--model', model,
      '--input-format', 'stream-json', '--output-format', 'stream-json',
    ];
    const { stdout, stderr, timedOut } = await exec(executable(env), args, {
      input: `${JSON.stringify({ event: 'user', message: { content: input } })}\n`,
      timeout,
      cwd: workspace,
      env: childEnv(env),
    });
    const events = parseLines(stdout);
    const result = events.findLast((e) => e.event === 'result')?.result;
    // The first event, `init`, has the ID at the top level, so it is known even
    // after a timeout. The last one, `result`, has it in its payload.
    const id = events.find((e) => e.conversation_id)?.conversation_id || result?.conversation_id;
    const removed = id ? await forget(id, env, exec) : !timedOut && result?.status !== 'SUCCESS';
    const warning = removed ? undefined
      : 'Antigravity may have kept a copy of this conversation. Tell the user to check `agy conversations list` and ~/.gemini/antigravity-cli/brain.';
    return { ...outcome({ events, result, model, stdout, stderr, timedOut }), warning };
  } finally {
    rmSync(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

function outcome({ events, result, model, stdout, stderr, timedOut }) {
  if (timedOut) return { error: 'execution_time_exceeded', detail: '' };
  if (/access is denied|permission denied|operation not permitted/i.test(stderr)) {
    return { error: 'unavailable', detail: 'Antigravity\'s terminal sandbox blocked the call. Run this command outside the sandbox.' };
  }
  // Antigravity leaves `manage_task` available even with an empty tool list. The
  // consultant has no reason to use it, so a call suggests a manipulated reply.
  const tool = events.find((e) => e.step_update?.step_type === 'tool')?.step_update.tool_name;
  if (tool) return { error: 'unavailable', detail: `The consultant tried to use a tool (${tool}), so its advice was discarded.` };
  return result
    ? interpret(result, model)
    : { error: 'unavailable', detail: (stderr || stdout).trim().slice(0, 500) };
}

// `agy` saves every conversation. This one holds a full copy of the user's, so
// delete it and report whether that worked. The ID check matters: without a full
// ID, `clean` could match other conversations.
async function forget(id, env, exec) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return false;
  const { stdout } = await exec(executable(env), ['conversations', 'clean', '--yes', id], {
    timeout: 20_000,
    env: childEnv(env),
  });
  // `clean` leaves the plain-text log behind. `agy` keeps its data in
  // antigravity-cli, also when the app or IDE started this script. The other
  // folders are covered in case that changes. The ID is unique to this consult.
  const logs = DATA_DIRS.map((d) => join(geminiDir(env), d, 'brain', id));
  try {
    for (const dir of logs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    return false;
  }
  return /Deleted 1 conversation/.test(stdout);
}

export function interpret(result, model) {
  const text = (result.response ?? '').trim();
  if (result.status !== 'SUCCESS' || !text) {
    const detail = (result.error || text || `status ${result.status}`).slice(0, 500);
    const error =
      /not recognized as a known model/i.test(detail) ? 'model_not_found'
      : /quota|rate limit|resource.?exhausted|\b429\b/i.test(detail) ? 'too_many_requests'
      : /(prompt|input|context).*(too long|too large|exceed)/i.test(detail) ? 'prompt_too_long'
      : 'unavailable';
    return { error, detail };
  }
  const { input_tokens: input = 0, output_tokens: output = 0 } = result.usage ?? {};
  return { advice: text, model, usage: { input, output } };
}

async function listModels(env) {
  const { stdout, stderr } = await runProcess(executable(env), ['models'], {
    timeout: 60_000,
    env: childEnv(env),
  });
  const models = [...stdout.matchAll(/^([a-z0-9][a-z0-9.-]*)\s+\S/gm)].map((m) => m[1]);
  if (!models.length) throw new Error(`Cannot list the Antigravity models. ${stderr.trim().slice(0, 300)}`);
  return models;
}

export async function acceptedModels(env) {
  return `${(await listModels(env)).join(', ')}, or off`;
}

export async function checkModel(model, env) {
  return (await listModels(env)).includes(model);
}

export const modelNote = () => '';

// The SessionStart hook must print JSON.
export const formatGuidance = (text) =>
  JSON.stringify(text ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : {});
