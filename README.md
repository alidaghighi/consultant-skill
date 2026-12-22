# advisor-skill

A Claude Code skill that recreates the deprecated [`/advisor`](https://code.claude.com/docs/en/advisor)
tool. At key moments, Claude hands its whole conversation to a second, stronger
model and continues with the guidance it gets back.

The built-in advisor turns off on January 5, 2027 for Claude subscriptions and
Console accounts, and on January 20, 2027 for the other platforms. This skill
does not use that server tool, so it does not depend on those dates.

> To keep the original instead, Claude Code v2.1.353 or later accepts
> `CLAUDE_CODE_ENABLE_DEPRECATED_ADVISOR=1` in the `env` block of
> `~/.claude/settings.json`. Anthropic does not say how long that will work.

## Install

Requires Claude Code and Node.js 20 or later. Copy the skill into your personal
skills folder, then start a new session:

```powershell
# Windows
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse skills\advisor "$HOME\.claude\skills\advisor"
```

```bash
# macOS, Linux
mkdir -p ~/.claude/skills && cp -r skills/advisor ~/.claude/skills/advisor
```

To follow changes in this repository, link the folder instead of copying it.

A personal skill named `advisor` replaces the built-in `/advisor` command. If
the built-in tool is still active, turn it off with `/advisor off` before you
install, so that Claude does not have two advisors.

## Use

| Command | Effect |
| :- | :- |
| `/advisor` | Show the current advisor and offer the choices |
| `/advisor opus` | Set the advisor: `fable`, `opus`, `sonnet`, or a full model ID |
| `/advisor off` | Turn it off |
| `/advisor consult` | Consult now. "Ask the advisor before you continue" also works |

The advisor is **off until you choose a model**, like the original. An advisor
must be at least as capable as the main model, so an Opus 5.6 session accepts
`opus` or `fable`, but not `sonnet`.

The choice is stored in `~/.claude/advisor-skill.json`. If that file does not
exist, the skill uses the `advisorModel` setting of the built-in tool. Set the
`ADVISOR_MODEL` environment variable to override both for one session.

### Get consults without asking

To have Claude consult on its own, add this to `~/.claude/CLAUDE.md`. The
skill's description alone is not a reliable trigger. In one trial of each with
Sonnet 5.6 on the same multi-step coding task, Claude consulted twice with this
text (before writing and before finishing) and not at all without it.

```markdown
## Advisor

Use the `advisor` skill (argument `consult`) to get a stronger model's review of the conversation. On any task that needs a design choice or more than a few steps:

- Consult BEFORE substantive work: before the first file write or edit, and before committing to an interpretation. Read-only orientation comes first and does not count.
- Consult again when the work is saved and you believe it is complete, BEFORE telling the user it is done.
- Consult when stuck or when considering a change of approach.

Skip it for simple questions and for short tasks whose next step is obvious. If it reports that it is off or unavailable, continue without it.
```

Small single-file tasks may still go ahead without a consult. Ask for one when
you want it.

To avoid a permission prompt when Claude starts the skill by itself, add
`"Skill(advisor)"` to `permissions.allow` in your settings.

## How it works

1. Claude invokes the skill, and `advisor.mjs` finds the session's transcript.
2. It renders the active conversation: user messages, Claude's text, tool calls,
   tool results, and injected context such as `CLAUDE.md`. Rewound branches,
   compacted history, and thinking are left out.
3. It sends that to the advisor model with `claude -p`, with no tools, no
   customizations, and no saved session. This uses your Claude Code login.
4. The advice returns as tool output, and Claude continues the task.

## Compared with the built-in advisor

| | Built-in | This skill |
| :- | :- | :- |
| Reads the full conversation | Yes | Yes, from the transcript file |
| Sees the system prompt and tool definitions | Yes | No, only injected context |
| Sees images | Not documented | No, a placeholder |
| Advisor instructions | Anthropic's, not published | [Written for this project](skills/advisor/scripts/advisor-prompt.md) |
| Runs | Inside the API request | As a Bash command, visible in the session |
| Conversation too long for the advisor | Error | Retries once with older tool output shortened |
| Models missing from the pairing table | Not attached | Allowed |
| Consults from subagents | Yes | No, a subagent would send the main conversation |
| `--advisor` flag | Yes | Use `ADVISOR_MODEL` |

## Cost and privacy

- Each consult sends the whole conversation to the advisor model again. Long
  sessions make each consult more expensive.
- On some plans Fable bills to usage credits. Claude Code asks for consent in
  interactive sessions, but **not** for `claude -p` calls like this one.
- The conversation goes to the provider Claude Code is configured to use, and
  nowhere else.

## Develop

```bash
npm test
```

The tests use a stand-in for the model, so they make no API calls. The skill
depends on Claude Code's transcript format, which is not a documented interface.
If consults stop working after an update, look at
`skills/advisor/scripts/transcript.mjs` first.
