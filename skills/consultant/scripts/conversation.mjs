// The host-neutral form of a conversation. Each host adapter turns its own
// transcript format into a list of items:
//   { kind: 'system' | 'tools' | 'context' | 'user' | 'assistant', text }
//   { kind: 'call', id, name, input }
//   { kind: 'result', id, text, error }

// Marks a consult that returned advice, so that later consults can count it.
export const REVIEWED = 'has reviewed the conversation.';

const LABELS = {
  system: 'system prompt',
  tools: 'available tools',
  context: 'system context',
  user: 'user',
  assistant: 'assistant',
};

function shorten(text, limit) {
  if (text.length <= limit) return text;
  const half = Math.floor(limit / 2);
  return `${text.slice(0, half)}\n[... ${text.length - 2 * half} characters cut ...]\n${text.slice(-half)}`;
}

// With toolLimit set, long tool calls and results are shortened, except in the
// most recent items, which matter most to the consultant.
export function render(items, { toolLimit = Infinity, keepRecent = 10 } = {}) {
  const names = new Map();
  return items
    .map((item, i) => {
      const limit = i >= items.length - keepRecent ? Infinity : toolLimit;
      if (item.kind === 'call') {
        names.set(item.id, item.name);
        return `[tool call: ${item.name}]\n${shorten(JSON.stringify(item.input), limit)}`;
      }
      if (item.kind === 'result') {
        return `[tool result: ${names.get(item.id) ?? 'unknown'}${item.error ? ' (error)' : ''}]\n${shorten(item.text, limit)}`;
      }
      return `[${LABELS[item.kind]}]\n${item.text}`;
    })
    .join('\n\n');
}

// Counts the consults that returned advice since the user's last message.
export function usesThisTurn(items) {
  const ids = new Set();
  let uses = 0;
  for (const item of items.slice(items.findLastIndex((i) => i.kind === 'user') + 1)) {
    if (item.kind === 'call' && /consultant\.mjs["']? consult\b/.test(item.input?.command ?? item.input?.CommandLine)) {
      ids.add(item.id);
    }
    if (item.kind === 'result' && ids.has(item.id) && item.text.includes(REVIEWED)) uses++;
  }
  return uses;
}

export function parseLines(text) {
  const entries = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // The session may be writing the last line right now.
    }
  }
  return entries;
}
