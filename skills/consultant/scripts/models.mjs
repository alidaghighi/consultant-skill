// Pairing rules from https://code.claude.com/docs/en/advisor#choose-an-advisor-model:
// a consultant must rank at or above the main model.

const ALIASES = { fable: 'claude-fable-5-2', opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' };
export const ALIAS_NAMES = Object.keys(ALIASES);

// Also finds the family in provider-specific IDs, such as us.anthropic.claude-opus-5-6.
export const family = (model) => /haiku|sonnet|opus|fable|mythos/.exec(model ?? '')?.[0];

// Returns null for a model newer than, or missing from, the published table.
export function rank(model) {
  const [, name, major, minor = '0'] =
    /^claude-(haiku|sonnet|opus|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(ALIASES[model] ?? model) ?? [];
  if (!name) return null;
  const version = Number(major) + Number(minor) / 100;
  switch (name) {
    case 'haiku':
      return version === 4.05 ? 0 : version === 5.05 ? 3 : null;
    case 'sonnet':
      return { 4.06: 1, 5: 3, 5.05: 5, 5.06: 6 }[version] ?? null;
    case 'opus':
      if (version >= 5) return 7;
      return { 4.06: 2, 4.07: 4, 4.08: 4 }[version] ?? null;
    default: // fable, mythos
      return version >= 5 ? 8 + version : null;
  }
}

export function isConsultantName(model) {
  return (Object.hasOwn(ALIASES, model) || /^claude-[a-z0-9.-]+(\[1m\])?$/.test(model)) && rank(model) !== 0;
}

// 'ok', 'too-weak', or 'unknown' when either model is not in the table.
export function checkPairing(main, consultant) {
  const [m, a] = [rank(main ?? ''), rank(consultant)];
  if (m === null || a === null) return 'unknown';
  return a >= m ? 'ok' : 'too-weak';
}
