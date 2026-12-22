# consultant-skill

A Claude Code skill that does the job of the deprecated built-in
[`/advisor`](https://code.claude.com/docs/en/advisor). At key moments, Claude
hands its whole conversation to a second, stronger model and continues with the
guidance it gets back.

The built-in advisor turns off on January 5, 2027 for Claude subscriptions and
Console accounts, and on January 20, 2027 for the other platforms. This skill
does not use that server tool, so it does not depend on those dates. It is an
independent project, not made by Anthropic. Its behavior follows Anthropic's
[advisor tool documentation](https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool).

## Install

Requires Claude Code and Node.js 20 or later. Copy the skill into your personal
skills folder, then start a new session:

```powershell
# Windows
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse skills\consultant "$HOME\.claude\skills\consultant"
```

```bash
# macOS, Linux
mkdir -p ~/.claude/skills && cp -r skills/consultant ~/.claude/skills/consultant
```

To follow changes in this repository, link the folder instead of copying it.

The skill has its own command and settings, so it does not touch the built-in
`/advisor`. If you use both, run `/advisor off` first, or Claude may pay for two
reviews.

## Use

| Command | Effect |
| :- | :- |
| `/consultant` | Show the current consultant and offer the choices |
| `/consultant opus` | Set the consultant: `fable`, `opus`, `sonnet`, or a full model ID |
| `/consultant off` | Turn it off |
| `/consultant consult` | Consult now. "Ask the consultant before you continue" also works |

The consultant is **off until you choose a model**. It must be at least as
capable as the main model, so an Opus 5.6 session accepts `opus` or `fable`, but
not `sonnet`.

Settings are stored in `~/.claude/consultant.json`:

```json
{
  "model": "opus",
  "maxUses": 3
}
```

`maxUses` is optional. It limits the consults that return advice between two of
your messages. Without it there is no limit. Set the `CONSULTANT_MODEL`
environment variable to override `model` for one session.

### Get consults without asking

To have Claude consult on its own, add this to `~/.claude/CLAUDE.md`. The
skill's description alone is not a reliable trigger. In one trial of each with
Sonnet 5.6 on the same multi-step coding task, Claude consulted twice with this
text (before writing and before finishing) and not at all without it.

```markdown
## Consultant

Use the `consultant` skill (argument `consult`) to get a stronger model's review of the conversation. On any task that needs a design choice or more than a few steps:

- Consult BEFORE substantive work: before the first file write or edit, before a todo list, and before committing to an interpretation. Read-only orientation comes first and does not count.
- Consult again when the work is saved and you believe it is complete, BEFORE telling the user it is done.
- Consult when stuck or when considering a change of approach.

Skip it for simple questions and for short tasks whose next step is obvious. If it reports that it is off or unavailable, continue without it.
```

Small single-file tasks may still go ahead without a consult. Ask for one when
you want it.

To avoid a permission prompt when Claude starts the skill by itself, add
`"Skill(consultant)"` to `permissions.allow` in your settings.

## How it works

1. Claude invokes the skill, and `consultant.mjs` finds the session's transcript.
2. It renders the active conversation: user messages, Claude's text, tool calls,
   tool results, and injected context such as `CLAUDE.md`. Rewound branches,
   compacted history, and thinking are left out.
3. It sends that to the consultant model with `claude -p`, with no tools, no
   customizations, and no saved session. This uses your Claude Code login.
4. The advice returns as tool output, and Claude continues the task.

## Compared with the built-in advisor

| | Built-in | This skill |
| :- | :- | :- |
| Reads the full conversation | Yes | Yes, from the transcript file |
| Sees the system prompt and tool definitions | Yes | No, only injected context |
| Sees images | Not documented | No, a placeholder |
| Reviewer instructions | Anthropic's, not published | [Written for this project](skills/consultant/scripts/consultant-prompt.md) |
| Runs | Inside the API request | As a Bash command, visible in the session |
| Conversation too long for the reviewer | Error | Retries once with older tool output shortened |
| Models missing from the pairing table | Not attached | Allowed |
| Consults from subagents | Yes | No, a subagent would send the main conversation |
| Limit on consults | `max_uses`, API only | `maxUses` |
| Hard limit on advice length | `max_tokens`, API only | No. Claude Code retries a cut-off reply and then drops it, so the instructions ask for brevity instead |
| Prompt caching | Optional, API only | Off, because these calls cannot share a cached prefix |
| Choose a model for one session | `--advisor` | `CONSULTANT_MODEL` |

## Cost and privacy

- Each consult sends the whole conversation to the consultant model again. Long
  sessions make each consult more expensive. The result line shows the tokens used.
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
`skills/consultant/scripts/transcript.mjs` first.
