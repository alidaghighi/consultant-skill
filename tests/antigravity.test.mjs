import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render, usesThisTurn } from '../skills/consultant/scripts/conversation.mjs';
import { consult, guidance } from '../skills/consultant/scripts/consultant.mjs';
import { interpret, parseTranscript, run as runAgy } from '../skills/consultant/scripts/hosts/antigravity.mjs';

let index = 0;
const step = (type, fields = {}, source = 'MODEL') =>
  ({ step_index: index++, source, type, status: 'DONE', ...fields });
const user = (content) => step('USER_INPUT', { content }, 'USER_EXPLICIT');
const planner = (fields) => step('PLANNER_RESPONSE', { model: 'gemini-helium-low', ...fields });
const jsonl = (steps) => steps.map((s) => JSON.stringify(s)).join('\n');
const text = (steps) => render(parseTranscript(jsonl(steps)).items);
const run = (command) => ({ name: 'run_command', args: { CommandLine: command } });

test.beforeEach(() => { index = 0; });

test('renders a conversation and pairs parallel results with their calls', () => {
  const steps = [
    user('Build it'),
    step('SYSTEM_MESSAGE', { content: 'RULES' }, 'SYSTEM_SDK'),
    planner({ content: 'On it.', thinking: 'SECRET', tool_calls: [{ name: 'read_file', args: { Path: 'a' } }, run('ls')] }),
    step('GENERIC', { content: 'A', media: [{ mime_type: 'image/png', uri: 'x' }] }),
    step('GENERIC', { content: 'B', exit_code: 1 }),
  ];
  const out = text(steps);
  assert.match(out, /\[user\]\nBuild it[\s\S]*\[system context\]\nRULES[\s\S]*\[assistant\]\nOn it\./);
  assert.match(out, /\[tool result: read_file\]\nA\n\[image\/png omitted\]/);
  assert.match(out, /\[tool result: run_command \(error\)\]\nB/);
  assert.doesNotMatch(out, /SECRET/);
  assert.equal(parseTranscript(jsonl(steps)).mainModel, 'gemini-helium-low');
});

test('links a background result to its call, so it counts as a consult', () => {
  const steps = [
    user('Go'),
    planner({ tool_calls: [run('node C:\\x\\consultant.mjs consult')] }),
    step('GENERIC', { content: 'Tool is running as a background task with task id: c1/task-8\nTask Description: x' }),
    step('SYSTEM_MESSAGE', { content: 'Task id "c1/task-8" finished with result:\nConsultant (m) has reviewed the conversation.' }, 'SYSTEM'),
  ];
  assert.equal(usesThisTurn(parseTranscript(jsonl(steps)).items), 1);
});

test('drops rewound steps and everything before a checkpoint', () => {
  const rewound = [user('START'), planner({ content: 'OLD' }), user('OLD QUESTION')];
  index = 1;
  const out = text([...rewound, planner({ content: 'NEW' })]);
  assert.match(out, /START[\s\S]*NEW/);
  assert.doesNotMatch(out, /OLD/);

  index = 0;
  const compacted = text([user('EARLY'), step('CHECKPOINT', { content: 'SUMMARY' }, 'SYSTEM'), user('LATE')]);
  assert.match(compacted, /SUMMARY[\s\S]*LATE/);
  assert.doesNotMatch(compacted, /EARLY/);
});

test('maps agy results to consultant outcomes', () => {
  assert.deepEqual(
    interpret({ status: 'SUCCESS', response: 'Do X\n', usage: { input_tokens: 5, output_tokens: 2 } }, 'm'),
    { advice: 'Do X', model: 'm', usage: { input: 5, output: 2 } });
  assert.equal(interpret({ status: 'ERROR', error: 'model x is not recognized as a known model' }).error, 'model_not_found');
  assert.equal(interpret({ status: 'ERROR', error: 'Quota reached' }).error, 'too_many_requests');
  assert.equal(interpret({ status: 'SUCCESS', response: '' }).error, 'unavailable');
});

function setup(t, steps, config) {
  const dir = mkdtempSync(join(tmpdir(), 'consultant-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const logs = join(dir, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript_full.jsonl'), jsonl(steps));
  writeFileSync(join(dir, 'consultant.json'), JSON.stringify(config));
  // The Claude Code session must be ignored when Antigravity runs inside one.
  return {
    ANTIGRAVITY_CONVERSATION_ID: 'c1', ANTIGRAVITY_APP_DATA_DIR: dir,
    CONSULTANT_GEMINI_DIR: dir, CLAUDE_CODE_SESSION_ID: 'other',
  };
}

test('consults from an Antigravity conversation and counts uses', async (t) => {
  const steps = [user('Build the thing'), planner({ tool_calls: [run('node "x/consultant.mjs" consult')] })];
  const config = { model: 'gemini-4-neon-high', maxUses: 1 };
  const env = setup(t, steps, config);
  const first = await consult({ env, run: async ({ model, input }) => {
    assert.equal(model, 'gemini-4-neon-high');
    assert.match(input, /Build the thing/);
    return { advice: 'Plan first.', model };
  } });
  assert.match(first, /has reviewed[\s\S]*Plan first\./);

  const again = setup(t, [...steps, step('GENERIC', { content: first })], config);
  const out = await consult({ env: again, run: () => assert.fail('must not be called') });
  assert.match(out, /max_uses_exceeded/);
});

test('the hook prints JSON, and nothing for the consultant itself', (t) => {
  const env = setup(t, [], { model: 'gemini-4-neon-high' });
  assert.match(JSON.parse(guidance(env)).injectSteps[0].systemMessage.systemMessage, /BEFORE substantive work/);
  assert.equal(guidance({ ...env, CONSULTANT_CHILD: '1' }), '{}');
});

const ID = '0197c6a6-45a1-45a3-8320-8088677f1483';
const init = { event: 'init', conversation_id: ID, init: {} };
const success = { event: 'result', result: { conversation_id: ID, status: 'SUCCESS', response: 'Do X' } };

// Runs a consult against a stand-in for agy that saves its log like the real one.
async function runWith(t, events, { dataDir = 'antigravity-cli', deleted = 1, ...processResult } = {}) {
  const env = setup(t, [], {});
  const log = join(env.CONSULTANT_GEMINI_DIR, dataDir, 'brain', ID);
  const other = join(env.CONSULTANT_GEMINI_DIR, dataDir, 'brain', 'other');
  mkdirSync(log, { recursive: true });
  mkdirSync(other);
  const cleaned = [];
  const result = await runAgy({
    model: 'm', input: 'x', env, timeout: 1000,
    promptFile: new URL('../skills/consultant/scripts/consultant-prompt.md', import.meta.url),
    exec: async (command, args) => {
      if (args[0] !== 'conversations') return { stdout: jsonl(events), stderr: '', timedOut: false, ...processResult };
      cleaned.push(args.at(-1));
      return { stdout: `Deleted ${deleted} conversation(s)` };
    },
  });
  assert.ok(existsSync(other), 'other conversations must stay');
  return { result, cleaned, logLeft: existsSync(log) };
}

test('deletes the saved consult, wherever agy reports the ID or keeps the log', async (t) => {
  for (const [events, options] of [
    [[init, success], {}],
    [[success], {}],
    [[init, success], { dataDir: 'antigravity' }],
    [[init], { timedOut: true }],
  ]) {
    const { result, cleaned, logLeft } = await runWith(t, events, options);
    assert.deepEqual(cleaned, [ID]);
    assert.equal(logLeft, false);
    assert.equal(result.warning, undefined);
  }
});

test('warns when a copy of the conversation may remain', async (t) => {
  const noId = { event: 'result', result: { status: 'SUCCESS', response: 'Do X' } };
  for (const [events, options] of [
    [[noId], {}],
    [[{ ...init, conversation_id: '--all' }, success], {}],
    [[init, success], { deleted: 0 }],
    [[], { timedOut: true }],
  ]) {
    const { result } = await runWith(t, events, options);
    assert.match(result.warning, /may have kept a copy/);
  }
  const env = setup(t, [user('Go')], { model: 'm' });
  assert.match(await consult({ env, run: async () => ({ advice: 'ok', warning: 'W' }) }), /ok\n\nWarning: W$/);
});

test('does not warn when agy failed before it saved anything', async (t) => {
  const { result, cleaned } = await runWith(t, [{ event: 'result', result: { conversation_id: '', status: 'ERROR', error: 'x is not recognized as a known model' } }]);
  assert.equal(result.error, 'model_not_found');
  assert.equal(result.warning, undefined);
  assert.deepEqual(cleaned, []);
});

test('discards the advice when the consultant used a tool', async (t) => {
  const tool = { event: 'step_update', step_update: { step_type: 'tool', tool_name: 'manage_task' } };
  const { result } = await runWith(t, [init, tool, success]);
  assert.equal(result.advice, undefined);
  assert.match(result.detail, /manage_task/);
});
