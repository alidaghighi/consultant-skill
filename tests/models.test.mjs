import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPairing, isConsultantName } from '../skills/consultant/scripts/models.mjs';

const pairs = [
  ['claude-haiku-4-5-20251001', 'claude-haiku-5-5', 'ok'],
  ['claude-opus-4-6', 'claude-sonnet-5', 'ok'],
  ['claude-opus-4-6', 'claude-sonnet-4-6', 'too-weak'],
  ['claude-sonnet-5', 'claude-haiku-5-5', 'ok'],
  ['claude-opus-4-8', 'claude-sonnet-5', 'too-weak'],
  ['claude-opus-4-8', 'claude-opus-4-7', 'ok'],
  ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'too-weak'],
  ['claude-sonnet-5-6', 'opus', 'ok'],
  ['claude-opus-5-6', 'claude-opus-5', 'ok'],
  ['claude-opus-5-6', 'sonnet', 'too-weak'],
  ['claude-fable-5', 'claude-fable-5-1', 'ok'],
  ['claude-fable-5-2', 'claude-fable-5-1', 'too-weak'],
  ['claude-fable-5', 'opus', 'too-weak'],
  ['claude-sonnet-9', 'opus', 'unknown'],
  [null, 'opus', 'unknown'],
];
for (const [main, consultant, expected] of pairs) {
  test(`${main} + ${consultant}: ${expected}`, () => {
    assert.equal(checkPairing(main, consultant), expected);
  });
}

test('validates consultant names', () => {
  for (const ok of ['opus', 'fable', 'sonnet', 'claude-haiku-5-5']) assert.ok(isConsultantName(ok), ok);
  for (const bad of ['gpt', '--tools', 'claude-haiku-4-5', 'toString', 'claude-x & calc']) {
    assert.ok(!isConsultantName(bad), bad);
  }
});
