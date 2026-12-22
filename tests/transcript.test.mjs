import test from 'node:test';
import assert from 'node:assert/strict';
import { activeEntries, mainModel, parseEntries, render } from '../skills/consultant/scripts/transcript.mjs';

const user = (uuid, parentUuid, content, extra = {}) =>
  ({ type: 'user', uuid, parentUuid, message: { content }, ...extra });
const assistant = (uuid, parentUuid, id, block) =>
  ({ type: 'assistant', uuid, parentUuid, message: { id, model: 'claude-sonnet-5-6', content: [block] } });
const call = (id, name = 'Read') => ({ type: 'tool_use', id, name, input: { path: id } });
const result = (id, content) => [{ type: 'tool_result', tool_use_id: id, content }];

test('keeps every result of parallel tool calls', () => {
  const entries = [
    user('u1', null, 'fix it'),
    assistant('a1', 'u1', 'm1', call('t1')),
    assistant('a2', 'a1', 'm1', call('t2')),
    user('r1', 'a1', result('t1', 'FIRST')),
    user('r2', 'a2', result('t2', 'SECOND')),
  ];
  const text = render(activeEntries(entries));
  assert.match(text, /FIRST/);
  assert.match(text, /SECOND/);
});

test('drops rewound branches, subagent messages and pre-compaction history', () => {
  const entries = [
    user('old', null, 'OLD'),
    { type: 'system', subtype: 'compact_boundary', uuid: 'c', parentUuid: null },
    user('s', 'c', 'SUMMARY'),
    user('x', 's', 'REWOUND'),
    user('side', 's', 'SIDECHAIN', { isSidechain: true }),
    user('y', 's', 'CURRENT'),
  ];
  const text = render(activeEntries(entries));
  assert.match(text, /SUMMARY[\s\S]*CURRENT/);
  assert.doesNotMatch(text, /OLD|REWOUND|SIDECHAIN/);
});

test('omits thinking and images, marks errors, includes system context', () => {
  const text = render([
    { type: 'attachment', uuid: 'z', rendered: [{ content: 'RULES' }] },
    assistant('a', null, 'm', { type: 'thinking', thinking: 'SECRET' }),
    assistant('b', 'a', 'm', call('t', 'Bash')),
    user('r', 'b', [{ type: 'tool_result', tool_use_id: 't', is_error: true, content: [{ type: 'text', text: 'boom' }, { type: 'image', source: {} }] }]),
  ]);
  assert.match(text, /\[system context\]\nRULES/);
  assert.match(text, /\[tool result: Bash \(error\)\]\nboom\n\[image omitted\]/);
  assert.doesNotMatch(text, /SECRET/);
});

test('shortens only old tool output', () => {
  const big = 'x'.repeat(5000);
  const entries = [user('r1', null, result('t1', big)), user('r2', 'r1', result('t2', big))];
  const text = render(entries, { toolLimit: 100, keepRecent: 1 });
  assert.match(text, /4900 characters cut/);
  assert.ok(text.includes(big));
});

test('tolerates a half-written last line and finds the main model', () => {
  const entries = parseEntries(`${JSON.stringify(assistant('a', null, 'm', call('t')))}\n{"type":"us`);
  assert.equal(entries.length, 1);
  assert.equal(mainModel(entries), 'claude-sonnet-5-6');
});
