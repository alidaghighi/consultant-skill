import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consult, guidance, interpret, setModel, status, usesThisTurn } from '../skills/consultant/scripts/consultant.mjs';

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
  assert.equal(setModel(env, 'opus'), 'Consultant set to opus');
  assert.match(status(env), /^Consultant: opus/);
  setModel(env, 'off');
  assert.match(await consult({ env, run: never }), /^Consultant is off/);
});

test('sends the full conversation and returns the advice', async (t) => {
  const env = setup(t);
  setModel(env, 'opus');
  const out = await consult({ env, run: async ({ model, input }) => {
    assert.equal(model, 'opus');
    assert.match(input, /Build the thing/);
    assert.ok(input.includes('y'.repeat(9000)));
    return { advice: 'Do X first.', model: 'claude-opus-5-6' };
  } });
  assert.match(out, /claude-opus-5-6\) has reviewed[\s\S]*Do X first\./);
});

test('ignores the built-in advisor setting, and CONSULTANT_MODEL overrides the saved model', (t) => {
  const env = setup(t, { settings: { advisorModel: 'fable' } });
  assert.match(status(env), /^Consultant: off/);
  setModel(env, 'sonnet');
  assert.match(status(env), /^Consultant: sonnet/);
  assert.match(status({ ...env, CONSULTANT_MODEL: 'opus' }), /^Consultant: opus/);
});

test('refuses a consultant weaker than the main model', async (t) => {
  const env = setup(t, { main: 'claude-opus-5-6' });
  assert.match(setModel(env, 'sonnet'), /stays inactive/);
  assert.match(await consult({ env, run: never }), /less capable than the main model/);
});

test('retries once with shortened tool output when the prompt is too long', async (t) => {
  const env = setup(t);
  setModel(env, 'opus');
  const sizes = [];
  const out = await consult({ env, run: async ({ input }) => {
    sizes.push(input.length);
    return sizes.length === 1 ? { error: 'prompt_too_long', detail: '' } : { advice: 'ok' };
  } });
  assert.equal(sizes.length, 2);
  assert.ok(sizes[1] < sizes[0] - 6000);
  assert.match(out, /shortened to fit/);
});

test('counts only successful consults since the last user prompt', () => {
  const pair = (id, output) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'node "C:/x/consultant.mjs" consult' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] } },
  ];
  const reviewed = 'Consultant (m) has reviewed the conversation.\n\nadvice';
  const entries = [
    { type: 'user', message: { content: 'first' } }, ...pair('1', reviewed),
    { type: 'user', message: { content: 'second' } }, ...pair('2', reviewed),
    { type: 'user', isMeta: true, message: { content: [{ type: 'text', text: 'skill body' }] } },
    ...pair('3', 'Consultant unavailable (overloaded).'), ...pair('4', reviewed),
  ];
  assert.equal(usesThisTurn(entries), 2);
});

test('maxUses stops further consults and survives a model change', async (t) => {
  const env = setup(t);
  const file = join(env.CLAUDE_CONFIG_DIR, 'consultant.json');
  writeFileSync(file, JSON.stringify({ model: 'opus', maxUses: 1 }));
  setModel(env, 'fable');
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

test('gives timing guidance only while a consultant is set', (t) => {
  const env = setup(t);
  assert.equal(guidance(env), '');
  setModel(env, 'opus');
  assert.match(guidance(env), /BEFORE substantive work/);
});

test('rejects unknown models and warns about Fable billing', (t) => {
  const env = setup(t);
  assert.throws(() => setModel(env, 'gpt'), /cannot act as a consultant/);
  assert.match(setModel(env, 'fable'), /usage credits/);
});

test('maps claude -p results to consultant outcomes', () => {
  assert.equal(interpret({ is_error: true, api_error_status: 404, result: 'x' }).error, 'model_not_found');
  assert.equal(interpret({ is_error: true, api_error_status: 400, result: 'Prompt is too long' }).error, 'prompt_too_long');
  assert.equal(interpret({ result: '' }).error, 'unavailable');
  assert.ok(interpret({ stop_reason: 'refusal', result: '' }).declined);
  assert.deepEqual(
    interpret({ result: 'ok', modelUsage: { 'claude-opus-5-6': { inputTokens: 5, cacheReadInputTokens: 2, outputTokens: 3 } } }),
    { advice: 'ok', model: 'claude-opus-5-6', usage: { input: 7, output: 3 } },
  );
});

test('runs when installed through a link', (t) => {
  const env = setup(t);
  const link = join(env.CLAUDE_CONFIG_DIR, 'linked');
  symlinkSync(fileURLToPath(new URL('../skills/consultant', import.meta.url)), link, 'junction');
  const out = execFileSync(process.execPath, [join(link, 'scripts', 'consultant.mjs'), 'status'], {
    env: { ...process.env, CONSULTANT_MODEL: '', ...env }, encoding: 'utf8',
  });
  assert.match(out, /^Consultant: off/);
});
