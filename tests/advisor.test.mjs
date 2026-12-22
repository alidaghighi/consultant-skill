import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consult, interpret, setModel, status } from '../skills/advisor/scripts/advisor.mjs';

function setup(t, { main = 'claude-sonnet-5-6', settings } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'advisor-test-'));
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
const never = () => assert.fail('the advisor must not be called');

test('is off until a model is chosen, and off again after off', async (t) => {
  const env = setup(t);
  assert.match(await consult({ env, run: never }), /^Advisor is off/);
  assert.equal(setModel(env, 'opus'), 'Advisor set to opus');
  assert.match(status(env), /^Advisor: opus/);
  setModel(env, 'off');
  assert.match(await consult({ env, run: never }), /^Advisor is off/);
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

test('uses advisorModel from settings, but an explicit off wins', async (t) => {
  const env = setup(t, { settings: { advisorModel: 'fable' } });
  assert.match(status(env), /^Advisor: fable/);
  setModel(env, 'off');
  assert.match(status(env), /^Advisor: off/);
  assert.match(status({ ...env, ADVISOR_MODEL: 'opus' }), /^Advisor: opus/);
});

test('refuses an advisor weaker than the main model', async (t) => {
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

test('rejects unknown models and warns about Fable billing', (t) => {
  const env = setup(t);
  assert.throws(() => setModel(env, 'gpt'), /cannot act as an advisor/);
  assert.match(setModel(env, 'fable'), /usage credits/);
});

test('maps claude -p results to advisor outcomes', () => {
  assert.equal(interpret({ is_error: true, api_error_status: 404, result: 'x' }).error, 'model_not_found');
  assert.equal(interpret({ is_error: true, api_error_status: 400, result: 'Prompt is too long' }).error, 'prompt_too_long');
  assert.equal(interpret({ result: '' }).error, 'unavailable');
  assert.ok(interpret({ stop_reason: 'refusal', result: '' }).declined);
});

test('runs when installed through a link', (t) => {
  const env = setup(t);
  const link = join(env.CLAUDE_CONFIG_DIR, 'linked');
  symlinkSync(fileURLToPath(new URL('../skills/advisor', import.meta.url)), link, 'junction');
  const out = execFileSync(process.execPath, [join(link, 'scripts', 'advisor.mjs'), 'status'], {
    env: { ...process.env, ADVISOR_MODEL: '', ...env }, encoding: 'utf8',
  });
  assert.match(out, /^Advisor: off/);
});
