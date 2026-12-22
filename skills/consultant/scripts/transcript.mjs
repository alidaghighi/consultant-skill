// Reads a Claude Code session transcript (.jsonl) and renders the active
// conversation as plain text for the consultant.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function findTranscript(configDir, sessionId) {
  const projects = join(configDir, 'projects');
  if (!sessionId || !existsSync(projects)) return null;
  for (const dir of readdirSync(projects)) {
    const file = join(projects, dir, `${sessionId}.jsonl`);
    if (existsSync(file)) return file;
  }
  return null;
}

export function parseEntries(text) {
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

const isMessage = (e) => e.type === 'user' || e.type === 'assistant';
const blocksOf = (e) =>
  Array.isArray(e.message?.content) ? e.message.content : [];

// The file keeps rewound branches and pre-compaction history. Walking parent
// links back from the newest message yields only what the main model sees: a
// compaction boundary has no parent, so the walk stops there.
export function activeEntries(entries) {
  const main = entries.filter((e) => e.uuid && !e.isSidechain);
  const byId = new Map(main.map((e) => [e.uuid, e]));
  const keep = new Set();
  let current = main.findLast(isMessage);
  while (current && !keep.has(current.uuid)) {
    keep.add(current.uuid);
    current = byId.get(current.parentUuid);
  }

  // Parallel tool calls fork the chain, so the walk misses sibling results.
  const messageIds = new Set();
  for (const e of main) {
    if (keep.has(e.uuid) && e.type === 'assistant') messageIds.add(e.message.id);
  }
  const toolIds = new Set();
  for (const e of main) {
    if (e.type !== 'assistant') continue;
    if (e.message.id && messageIds.has(e.message.id)) keep.add(e.uuid);
    if (!keep.has(e.uuid)) continue;
    for (const b of blocksOf(e)) if (b.type === 'tool_use') toolIds.add(b.id);
  }
  for (const e of main) {
    if (blocksOf(e).some((b) => b.type === 'tool_result' && toolIds.has(b.tool_use_id))) {
      keep.add(e.uuid);
    }
  }
  return main.filter((e) => keep.has(e.uuid));
}

export function mainModel(entries) {
  return (
    entries.findLast((e) => e.type === 'assistant' && e.message?.model?.startsWith('claude-'))
      ?.message.model ?? null
  );
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (b.type === 'text' ? b.text : `[${b.type} omitted]`))
    .join('\n');
}

function shorten(text, limit) {
  if (text.length <= limit) return text;
  const half = Math.floor(limit / 2);
  return `${text.slice(0, half)}\n[... ${text.length - 2 * half} characters cut ...]\n${text.slice(-half)}`;
}

// With toolLimit set, long tool calls and results are shortened, except in the
// most recent entries, which matter most to the consultant.
export function render(entries, { toolLimit = Infinity, keepRecent = 10 } = {}) {
  const names = new Map();
  const out = [];
  entries.forEach((e, i) => {
    const limit = i >= entries.length - keepRecent ? Infinity : toolLimit;
    if (e.type === 'attachment') {
      const text = contentText(e.rendered?.flatMap?.((m) =>
        typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content ?? []));
      if (text) out.push(`[system context]\n${text}`);
      return;
    }
    if (!isMessage(e)) return;
    if (typeof e.message.content === 'string') {
      out.push(`[${e.isMeta ? 'system context' : e.type}]\n${e.message.content}`);
      return;
    }
    for (const b of blocksOf(e)) {
      if (b.type === 'text') {
        out.push(`[${e.isMeta ? 'system context' : e.type}]\n${b.text}`);
      } else if (b.type === 'tool_use') {
        names.set(b.id, b.name);
        out.push(`[tool call: ${b.name}]\n${shorten(JSON.stringify(b.input), limit)}`);
      } else if (b.type === 'tool_result') {
        const status = b.is_error ? ' (error)' : '';
        out.push(`[tool result: ${names.get(b.tool_use_id) ?? 'unknown'}${status}]\n${shorten(contentText(b.content), limit)}`);
      } else if (!b.type.includes('thinking')) {
        out.push(`[${e.type}: ${b.type} omitted]`);
      }
    }
  });
  return out.join('\n\n');
}

export function loadConversation(file) {
  return activeEntries(parseEntries(readFileSync(file, 'utf8')));
}
