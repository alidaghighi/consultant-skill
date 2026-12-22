#!/usr/bin/env node
// Usage: consultant.mjs consult | status | off | <model>
// The plugin's SessionStart hook runs: consultant.mjs guidance
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ALIAS_NAMES, checkPairing, isConsultantName } from './models.mjs';
import { findTranscript, loadConversation, mainModel, render } from './transcript.mjs';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const PROMPT_FILE = join(SCRIPTS_DIR, 'consultant-prompt.md');
const GUIDANCE_FILE = join(SCRIPTS_DIR, 'guidance.md');
const TIMEOUT_MS = 9 * 60 * 1000; // Below the Bash tool's 10-minute limit.
const MAX_STDIN_BYTES = 9.5 * 1024 * 1024; // `claude -p` rejects more than 10MB.
const TRIMMED_TOOL_CHARS = 2000;
const REVIEWED = 'has reviewed the conversation.';

const configDir = (env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const configFile = (env) => join(configDir(env), 'consultant.json');

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

// CONSULTANT_MODEL covers one session. The built-in advisor's settings are
// deliberately not read, so the two stay independent.
export function consultantModel(env) {
  const model = env.CONSULTANT_MODEL || readJson(configFile(env)).model;
  return !model || model === 'off' ? null : model;
}

function saveModel(env, model) {
  const config = { ...readJson(configFile(env)), model };
  mkdirSync(configDir(env), { recursive: true });
  writeFileSync(configFile(env), `${JSON.stringify(config, null, 2)}\n`);
}

function maxUses(env) {
  const { maxUses: value } = readJson(configFile(env));
  if (value === undefined) return Infinity;
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`maxUses in ${configFile(env)} must be a whole number of 1 or more.`);
  }
  return value;
}

// Counts the consults that returned advice since the user's last message.
export function usesThisTurn(entries) {
  const isPrompt = (e) =>
    e.type === 'user' && !e.isMeta &&
    (typeof e.message.content === 'string' || e.message.content.some((b) => b.type === 'text'));
  const ids = new Set();
  let uses = 0;
  for (const e of entries.slice(entries.findLastIndex(isPrompt) + 1)) {
    if (!Array.isArray(e.message?.content)) continue;
    for (const b of e.message.content) {
      if (b.type === 'tool_use' && /consultant\.mjs["']? consult\b/.test(b.input?.command)) ids.add(b.id);
      if (b.type === 'tool_result' && ids.has(b.tool_use_id) && JSON.stringify(b.content).includes(REVIEWED)) uses++;
    }
  }
  return uses;
}

export function runClaude({ model, input, env }) {
  return new Promise((resolve) => {
    const args = [
      '-p', '--model', model,
      '--system-prompt-file', PROMPT_FILE,
      '--tools', '', '--strict-mcp-config', '--safe-mode',
      '--no-session-persistence', '--output-format', 'json',
    ];
    const child = spawn(env.CLAUDE_CODE_EXECPATH || 'claude', args, {
      cwd: tmpdir(),
      env: {
        ...env,
        CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1',
        // Consults never share a cached prefix, so a cache write is pure cost.
        DISABLE_PROMPT_CACHING: '1',
      },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.stdin.on('error', () => {}); // An early exit is reported by 'close'.
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ error: 'unavailable', detail: error.message });
    });
    child.on('close', () => {
      clearTimeout(timer);
      if (timedOut) return resolve({ error: 'execution_time_exceeded', detail: '' });
      try {
        resolve(interpret(JSON.parse(stdout)));
      } catch {
        resolve({ error: 'unavailable', detail: (stderr || stdout).trim().slice(0, 500) });
      }
    });
    child.stdin.end(input);
  });
}

// Maps a `claude -p` result to the error codes the built-in consultant reported.
export function interpret(result) {
  const text = String(result.result ?? '').trim();
  if (result.stop_reason === 'refusal') return { declined: true, detail: text };
  if (result.is_error || !text) {
    const byStatus = { 404: 'model_not_found', 413: 'prompt_too_long', 429: 'too_many_requests', 529: 'overloaded' };
    const error = /prompt is too long/i.test(text)
      ? 'prompt_too_long'
      : byStatus[result.api_error_status] ?? 'unavailable';
    return { error, detail: text };
  }
  const used = Object.values(result.modelUsage ?? {});
  const sum = (key) => used.reduce((total, u) => total + (u[key] ?? 0), 0);
  return {
    advice: text,
    model: Object.keys(result.modelUsage ?? {}).join(', '),
    usage: {
      input: sum('inputTokens') + sum('cacheReadInputTokens') + sum('cacheCreationInputTokens'),
      output: sum('outputTokens'),
    },
  };
}

function buildInput(transcript) {
  // A random tag keeps transcript content from closing the quoted block.
  const tag = `transcript-${randomBytes(6).toString('hex')}`;
  return `The executor is consulting you now. Its conversation so far:\n\n<${tag}>\n${transcript}\n</${tag}>\n\nGive the executor your advice for this point in the task.`;
}

export async function consult({ env, run = runClaude }) {
  const model = consultantModel(env);
  if (!model) return 'Consultant is off. Continue without it, and do not consult it again this session unless the user turns it on.';
  if (!isConsultantName(model)) return `Consultant unavailable (model_not_found): "${model}" cannot act as a consultant.`;

  const file = findTranscript(configDir(env), env.CLAUDE_CODE_SESSION_ID);
  if (!file) return 'Consultant unavailable (unavailable): no transcript found for this session.';
  const entries = loadConversation(file);
  const main = mainModel(entries);
  if (checkPairing(main, model) === 'too-weak') {
    return `Consultant unavailable: ${model} is less capable than the main model ${main}. Continue without it. The user can pick another with /consultant.`;
  }

  const limit = maxUses(env);
  if (usesThisTurn(entries) >= limit) {
    return `Consultant unavailable (max_uses_exceeded): the limit is ${limit} per turn. Continue without further advice this turn.`;
  }

  let trimmed = false;
  let input = buildInput(render(entries));
  const trim = () => {
    trimmed = true;
    input = buildInput(render(entries, { toolLimit: TRIMMED_TOOL_CHARS }));
  };
  if (Buffer.byteLength(input) > MAX_STDIN_BYTES) trim();
  let result = await run({ model, input, env });
  if (result.error === 'prompt_too_long' && !trimmed) {
    trim();
    result = await run({ model, input, env });
  }

  if (result.declined) return `Consultant declined to advise on this request\n${result.detail}`.trim();
  if (result.error) return `Consultant unavailable (${result.error}). Continue without it.\n${result.detail}`.trim();
  const note = trimmed ? ' Older tool output was shortened to fit.' : '';
  const tokens = result.usage ? ` Tokens: ${result.usage.input} in, ${result.usage.output} out.` : '';
  return `Consultant (${result.model || model}) ${REVIEWED}${note}${tokens}\n\n${result.advice}`;
}

function currentMain(env) {
  const file = findTranscript(configDir(env), env.CLAUDE_CODE_SESSION_ID);
  return file && mainModel(loadConversation(file));
}

function pairingNote(env, model) {
  const main = currentMain(env);
  return checkPairing(main, model) === 'too-weak'
    ? `\n${model} is less capable than the current main model ${main}, so it stays inactive until you switch with /model.`
    : '';
}

export function status(env) {
  const model = consultantModel(env);
  const accepted = `Accepted: ${ALIAS_NAMES.join(', ')}, a full model ID, or off.`;
  return model
    ? `Consultant: ${model}. ${accepted}${pairingNote(env, model)}`
    : `Consultant: off. ${accepted}`;
}

// Tells Claude when to consult. Prints nothing while the consultant is off.
export function guidance(env) {
  return consultantModel(env) ? readFileSync(GUIDANCE_FILE, 'utf8').trim() : '';
}

export function setModel(env, choice) {
  if (choice !== 'off' && !isConsultantName(choice)) {
    throw new Error(`"${choice}" cannot act as a consultant. Use ${ALIAS_NAMES.join(', ')}, a full model ID such as claude-opus-5-6, or off.`);
  }
  saveModel(env, choice);
  const override = env.CONSULTANT_MODEL && env.CONSULTANT_MODEL !== choice
    ? `\nCONSULTANT_MODEL=${env.CONSULTANT_MODEL} still overrides this in the current session.`
    : '';
  if (choice === 'off') return `Consultant turned off${override}`;
  const credits = /fable|mythos/.test(choice)
    ? '\nOn some plans this model bills to usage credits, and the skill\'s calls are billed without a consent prompt.'
    : '';
  return `Consultant set to ${choice}${pairingNote(env, choice)}${credits}${override}`;
}

async function main([command = 'status', ...rest]) {
  if (command === 'consult') return consult({ env: process.env });
  if (rest.length) throw new Error('Usage: consultant.mjs consult | status | off | <model>');
  if (command === 'status') return status(process.env);
  if (command === 'guidance') return guidance(process.env);
  return setModel(process.env, command);
}

// Resolve links first: the skill may be installed as a symlink or junction.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const output = await main(process.argv.slice(2));
    if (output) console.log(output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
