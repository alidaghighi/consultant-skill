import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { usesThisTurn } from '../skills/consultant/scripts/conversation.mjs';
import { consult, guidance, setModel, status } from '../skills/consultant/scripts/consultant.mjs';

function setup(t, { main = 'claude-sonnet-5-6', settings } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'consultant-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'projects', 'p'), { recursive: true });
  const lines = [
    { type: 'user', uuid: 'u', parentUuid: null, message: { content: 'Build the thing' } },
    { type: 'assistant', uuid: 'a', parentUuid: 'u', message: { id: 'm', model: main, content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] } },
    { type: 'user', uuid: 'r', parentUuid: 'a', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'y'.repeat(9000) }] } },
    ...Array.from({ length: 12 }, (_, i) => (
      { type: 'user', uuid: `n${i}`, parentUuid: i ? `n${i - 1}` : 'r', message: { content: `note ${i}` } })),
  ];
  writeFileSync(join(dir, 'projects', 'p', 's1.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n'));
  if (settings) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings));
  return { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_SESSION_ID: 's1' };
}
const never = () => assert.fail('the consultant must not be called');

test('is off until a model is chosen, and off again after off', async (t) => {
  const env = setup(t);
  assert.match(await consult({ env, run: never }), /^Consultant is off/);
  assert.match(await setModel(env, 'opus'), /^Consultant set to opus\n/);
  assert.match(await status(env), /^Consultant: opus/);
  await setModel(env, 'off');
  assert.match(await consult({ env, run: never }), /^Consultant is off/);
});

test('states the risks when it is turned on, not when the model changes', async (t) => {
  const env = setup(t);
  assert.match(await setModel(env, 'opus'), /secrets[\s\S]*Prompt injection/);
  assert.doesNotMatch(await setModel(env, 'fable'), /Prompt injection/);
  assert.doesNotMatch(await setModel(env, 'off'), /Prompt injection/);
  assert.match(await setModel(env, 'opus'), /Prompt injection/);
});

test('sends the full conversation and returns the advice', async (t) => {
  const env = setup(t);
  await setModel(env, 'opus');
  const out = await consult({ env, run: async ({ model, input }) => {
    assert.equal(model, 'opus');
    assert.match(input, /Build the thing/);
    assert.ok(input.includes('y'.repeat(9000)));
    return { advice: 'Do X first.', model: 'claude-opus-5-6', cost: 0.123 };
  } });
  assert.match(out, /claude-opus-5-6\) has reviewed.*About \$0\.12 at API prices\.[\s\S]*Do X first\./);
});

test('ignores the built-in advisor setting, and CONSULTANT_MODEL overrides the saved model', async (t) => {
  const env = setup(t, { settings: { advisorModel: 'fable' } });
  assert.match(await status(env), /^Consultant: off/);
  await setModel(env, 'sonnet');
  assert.match(await status(env), /^Consultant: sonnet/);
  assert.match(await status({ ...env, CONSULTANT_MODEL: 'opus' }), /^Consultant: opus/);
});

test('refuses a consultant weaker than the main model', async (t) => {
  const env = setup(t, { main: 'claude-opus-5-6' });
  assert.match(await setModel(env, 'sonnet'), /stays inactive/);
  assert.match(await consult({ env, run: never }), /less capable than the main model/);
});

test('retries once with shortened tool output when the prompt is too long', async (t) => {
  const env = setup(t);
  await setModel(env, 'opus');
  const sizes = [];
  const out = await consult({ env, run: async ({ input }) => {
    sizes.push(input.length);
    return sizes.length === 1 ? { error: 'prompt_too_long', detail: '' } : { advice: 'ok' };
  } });
  assert.equal(sizes.length, 2);
  assert.ok(sizes[1] < sizes[0] - 6000);
  assert.match(out, /shortened[\s\S]*to fit/);
});

test('counts only successful consults since the last user prompt', () => {
  const pair = (id, text) => [
    { kind: 'call', id, name: 'Bash', input: { command: 'node "C:/x/consultant.mjs" consult' } },
    { kind: 'result', id, text },
  ];
  const reviewed = 'Consultant (m) has reviewed the conversation.\n\nadvice';
  const items = [
    { kind: 'user', text: 'first' }, ...pair('1', reviewed),
    { kind: 'user', text: 'second' }, ...pair('2', reviewed),
    { kind: 'context', text: 'skill body' },
    ...pair('3', 'Consultant unavailable (overloaded).'), ...pair('4', reviewed),
  ];
  assert.equal(usesThisTurn(items), 2);
});

test('maxUses stops further consults and survives a model change', async (t) => {
  const env = setup(t);
  const file = join(env.CLAUDE_CONFIG_DIR, 'consultant.json');
  writeFileSync(file, JSON.stringify({ model: 'opus', maxUses: 1 }));
  await setModel(env, 'fable');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { model: 'fable', maxUses: 1 });
  const transcript = join(env.CLAUDE_CONFIG_DIR, 'projects', 'p', 's1.jsonl');
  const run = async () => ({ advice: 'ok' });
  const first = await consult({ env, run });
  assert.match(first, /has reviewed/);
  appendFileSync(transcript, '\n' + [
    { type: 'assistant', uuid: 'c1', parentUuid: 'n11', message: { id: 'm2', model: 'claude-sonnet-5-6', content: [{ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'node "x/consultant.mjs" consult' } }] } },
    { type: 'user', uuid: 'c2', parentUuid: 'c1', message: { content: [{ type: 'tool_result', tool_use_id: 'c', content: first }] } },
  ].map((l) => JSON.stringify(l)).join('\n'));
  assert.match(await consult({ env, run: never }), /max_uses_exceeded/);
  writeFileSync(file, JSON.stringify({ model: 'opus', maxUses: 0 }));
  await assert.rejects(consult({ env, run: never }), /maxUses/);
});

test('gives timing guidance only while a consultant is set', async (t) => {
  const env = setup(t);
  assert.equal(guidance(env), '');
  await setModel(env, 'opus');
  assert.match(guidance(env), /BEFORE substantive work/);
});

test('rejects unknown models and warns about Fable billing', async (t) => {
  const env = setup(t);
  await assert.rejects(setModel(env, 'gpt'), /cannot act as a consultant/);
  assert.match(await setModel(env, 'fable'), /usage credits/);
});

test('runs when installed through a link', async (t) => {
  const env = setup(t);
  const link = join(env.CLAUDE_CONFIG_DIR, 'linked');
  symlinkSync(fileURLToPath(new URL('../skills/consultant', import.meta.url)), link, 'junction');
  const out = execFileSync(process.execPath, [join(link, 'scripts', 'consultant.mjs'), 'status'], {
    env: { ...process.env, CONSULTANT_MODEL: '', ...env }, encoding: 'utf8',
  });
  assert.match(out, /^Consultant: off/);
});

test('passes images on, and drops them when the prompt is too long', async (t) => {
  const env = setup(t);
  await setModel(env, 'opus');
  const file = join(env.CLAUDE_CONFIG_DIR, 'projects', 'p', 's1.jsonl');
  appendFileSync(file, '\n' + JSON.stringify({ type: 'user', uuid: 'i', parentUuid: 'n11', message: { content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA' } }] } }));
  const counts = [];
  await consult({ env, run: async ({ input, images }) => {
    counts.push(images.length);
    assert.equal(/Attached after this text: image 1 /.test(input), images.length === 1);
    return counts.length === 1 ? { error: 'prompt_too_long', detail: '' } : { advice: 'ok' };
  } });
  assert.deepEqual(counts, [1, 0]);
});

test('a subagent consults about its own conversation', async (t) => {
  const env = setup(t);
  await setModel(env, 'opus');
  const dir = join(env.CLAUDE_CONFIG_DIR, 'projects', 'p', 's1', 'subagents');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'agent-a1.jsonl'), JSON.stringify(
    { type: 'user', uuid: 'x', parentUuid: null, isSidechain: true, message: { content: 'SUBTASK' } }));

  const input = { hook_event_name: 'SubagentStart', agent_id: 'a1' };
  const { hookSpecificOutput } = JSON.parse(guidance(env, input));
  assert.equal(hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(hookSpecificOutput.additionalContext, /BEFORE substantive work[\s\S]*consult --agent a1/);

  await consult({ env, agentId: 'a1', run: async ({ input: text }) => {
    assert.match(text, /SUBTASK/);
    assert.doesNotMatch(text, /Build the thing/);
    return { advice: 'ok' };
  } });
  for (const agentId of ['missing', '../../s1']) {
    assert.match(await consult({ env, agentId, run: never }), /no transcript found/);
  }
  await setModel(env, 'off');
  assert.equal(guidance(env, input), '');
});

test('gives the agent the guidance as soon as the consultant is turned on', async (t) => {
  const env = setup(t);
  assert.match(await setModel(env, 'opus'), /For the agent only[\s\S]*BEFORE substantive work/);
  assert.doesNotMatch(await setModel(env, 'fable'), /For the agent only/);
  assert.doesNotMatch(await setModel(env, 'off'), /For the agent only/);
});

test('tells the user at session start when the consultant is inactive', async (t) => {
  const env = setup(t);
  await setModel(env, 'sonnet');
  const start = (model) => guidance(env, { hook_event_name: 'SessionStart', model });
  const { systemMessage, hookSpecificOutput } = JSON.parse(start('claude-opus-5-6'));
  assert.match(systemMessage, /sonnet is less capable than the main model claude-opus-5-6/);
  assert.match(hookSpecificOutput.additionalContext, /BEFORE substantive work/);
  assert.match(start('claude-haiku-5-5'), /^## Consultant/);
  assert.match(start(undefined), /^## Consultant/);
});
