import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../skills/consultant/scripts/conversation.mjs';
import { interpret, parseTranscript, userMessage } from '../skills/consultant/scripts/hosts/claude-code.mjs';

const toItems = (entries) => parseTranscript(entries.map((e) => JSON.stringify(e)).join('\n')).items;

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
  const text = render(toItems(entries));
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
  const text = render(toItems(entries));
  assert.match(text, /SUMMARY[\s\S]*CURRENT/);
  assert.doesNotMatch(text, /OLD|REWOUND|SIDECHAIN/);
});

test('omits thinking and unreadable images, marks errors, includes system context', () => {
  const text = render(toItems([
    { type: 'attachment', uuid: 'z', parentUuid: null, rendered: [{ content: 'RULES' }] },
    assistant('a', 'z', 'm', { type: 'thinking', thinking: 'SECRET' }),
    assistant('b', 'a', 'm', call('t', 'Bash')),
    user('r', 'b', [{ type: 'tool_result', tool_use_id: 't', is_error: true, content: [{ type: 'text', text: 'boom' }, { type: 'image', source: {} }] }]),
  ]));
  assert.match(text, /\[system context\]\nRULES/);
  assert.match(text, /\[tool result: Bash \(error\)\]\nboom\n\[image omitted\]/);
  assert.doesNotMatch(text, /SECRET/);
});

test('shortens only old tool output', () => {
  const big = 'x'.repeat(5000);
  const entries = [
    assistant('a1', null, 'm1', call('t1')), user('r1', 'a1', result('t1', big)),
    assistant('a2', 'r1', 'm2', call('t2')), user('r2', 'a2', result('t2', big)),
  ];
  const text = render(toItems(entries), { toolLimit: 100, keepRecent: 1 });
  assert.match(text, /4900 characters cut/);
  assert.ok(text.includes(big));
});

test('tolerates a half-written last line and finds the main model', () => {
  const { items, mainModel } = parseTranscript(`${JSON.stringify(assistant('a', null, 'm', call('t')))}\n{"type":"us`);
  assert.equal(items.length, 1);
  assert.equal(mainModel, 'claude-sonnet-5-6');
});

test('maps claude -p results to consultant outcomes', () => {
  assert.equal(interpret({ is_error: true, api_error_status: 404, result: 'x' }).error, 'model_not_found');
  assert.equal(interpret({ is_error: true, api_error_status: 400, result: 'Prompt is too long' }).error, 'prompt_too_long');
  assert.equal(interpret({ result: '' }).error, 'unavailable');
  assert.ok(interpret({ stop_reason: 'refusal', result: '' }).declined);
  assert.deepEqual(
    interpret({ result: 'ok', modelUsage: { 'claude-opus-5-6': { inputTokens: 5, cacheReadInputTokens: 2, outputTokens: 3 } }, total_cost_usd: 0.1 }),
    { advice: 'ok', model: 'claude-opus-5-6', usage: { input: 7, output: 3 }, cost: 0.1 },
  );
});

test('rejects advice from a model that Claude Code substituted', () => {
  const answeredBy = (name) => ({ result: 'ok', modelUsage: { [name]: {} } });
  assert.equal(interpret(answeredBy('claude-opus-5-6'), 'sonnet').error, 'model_not_allowed');
  assert.equal(interpret(answeredBy('claude-opus-5-5'), 'opus').advice, 'ok');
  assert.equal(interpret(answeredBy('us.anthropic.claude-opus-5-6'), 'claude-opus-5-6').advice, 'ok');
  assert.equal(interpret(answeredBy('my-gateway-model'), 'opus').advice, 'ok');
});

test('puts the latest system prompt and tool summaries first', () => {
  const snapshot = (uuid, parentUuid, attachment) =>
    ({ type: 'attachment', uuid, parentUuid, attachment: { type: 'prompt_snapshot', ...attachment } });
  const items = toItems([
    user('u', null, 'hello'),
    snapshot('s1', 'u', { systemPrompt: ['OLD'], tools: [{ name: 'Bash', description: 'Runs a command.\nLONG DETAILS', input_schema: {} }] }),
    snapshot('s2', 's1', { systemPrompt: ['BE TERSE', 'BE SAFE'] }),
    user('v', 's2', 'go on'),
  ]);
  const text = render(items);
  assert.match(text, /^\[system prompt\]\nBE TERSE\nBE SAFE\n\n\[available tools\]\n- Bash: Runs a command\.\n\n\[user\]\nhello/);
  assert.doesNotMatch(text, /OLD|LONG DETAILS/);
});

test('numbers images and sends the newest ones', () => {
  const image = (data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } });
  const parse = (blocks) => parseTranscript(JSON.stringify(user('u', null, blocks)));
  const { items, images } = parse([image('A'), { type: 'tool_result', tool_use_id: 't', content: [image('B')] }]);
  assert.match(render(items), /\[image 1\][\s\S]*\[image 2\]/);
  assert.deepEqual(images.map((i) => i.data), ['A', 'B']);

  const many = parse(Array.from({ length: 25 }, (_, i) => image(`d${i + 1}`))).images;
  assert.deepEqual([many.length, many[0].number, many.at(-1).number], [20, 6, 25]);
  const big = 'x'.repeat(3 * 1024 * 1024);
  assert.deepEqual(parse([image(big), image(big)]).images.map((i) => i.number), [2]);

  const { content } = JSON.parse(userMessage('TEXT', images)).message;
  assert.deepEqual(content.map((b) => b.type), ['text', 'text', 'image', 'text', 'image']);
  assert.equal(content[4].source.data, 'B');
});
