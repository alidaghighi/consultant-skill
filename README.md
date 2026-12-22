# consultant-skill

A plugin for Claude Code and Google Antigravity. At key moments, the agent hands
its whole conversation to a second, stronger model and continues with the
guidance it gets back. It does the job of Claude Code's deprecated built-in
[`/advisor`](https://code.claude.com/docs/en/advisor).

The built-in advisor turns off on January 5, 2027 for Claude subscriptions and
Console accounts, and on January 20, 2027 for the other platforms. Claude Code
2.1.353 or later can keep it on with the environment variable
[`CLAUDE_CODE_ENABLE_DEPRECATED_ADVISOR=1`](https://code.claude.com/docs/en/env-vars#variables).
Anthropic does not say for how long. This skill
does not use that server tool, so it does not depend on those dates. It is an
independent project, not made by Anthropic. Its behavior follows Anthropic's
[advisor tool documentation](https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool).

## Before you install

- **Prompt injection.** The consultant reads everything in the conversation,
  including web pages and files the agent opened. Hostile text there can influence
  its advice, and the agent gives that advice serious weight. Review risky actions
  yourself, and keep permission prompts on.
- **Your data.** Each consult sends the whole conversation to the consultant model.
  Secrets in it are not removed.

[SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md) have the details. The skill
also shows these risks when you turn the consultant on.

## Install in Claude Code

You need [Node.js](https://nodejs.org) 20 or later. In Claude Code, run:

```
/plugin install consultant --marketplace alidaghighi/consultant-skill
```

Then choose the model that gives the advice:

```
/consultant opus
```

That is all. Claude now consults on its own at key moments, in this session and in
new ones.

<details>
<summary>Claude Code older than 2.1.275</summary>

```
/plugin marketplace add alidaghighi/consultant-skill
/plugin install consultant@consultant-skill
```

</details>

To update it, run `claude plugin update consultant@consultant-skill` in your shell.
To remove it, see [Uninstall](#uninstall).

The skill has its own command and settings, so it does not touch the built-in
`/advisor`. If you use both, run `/advisor off` first, or Claude may pay for two
reviews.

<details>
<summary>

### Try the nightly version

</summary>

New features for Claude Code appear in the nightly version first. It gets less
testing than the stable version and can break. The
[releases page](https://github.com/alidaghighi/consultant-skill/releases) lists
what is new in each one, marked "Pre-release".

Both versions use the same plugin name, so you can have only one at a time. In your
shell:

1. If you have the stable version, remove it. Your settings are kept.

   ```bash
   claude plugin uninstall consultant@consultant-skill
   claude plugin marketplace remove consultant-skill
   ```

2. Install the nightly version:

   ```bash
   claude plugin marketplace add alidaghighi/consultant-skill#nightly
   claude plugin install consultant@consultant-skill
   ```

3. Start a new session. If you have not chosen a consultant yet, run
   `/consultant opus`.

</details>

To update it, run `claude plugin update consultant@consultant-skill`. To stay on one
nightly version, use its tag in step 2 instead, such as `#v0.3.0-nightly.1`.

To go back to the stable version, repeat step 1, then run step 2 without `#nightly`.

## Install in Antigravity

You need [Node.js](https://nodejs.org) 20 or later and the
[Antigravity CLI](https://antigravity.google/docs/cli/headless), signed in. In
your shell, run:

```bash
agy plugin install https://github.com/alidaghighi/consultant-skill
```

Then set the consultant in Antigravity, and start a new conversation:

```
/consultant gemini-4-neon-high
```

`/consultant` lists the models your plan offers, which can include Claude models.
Google does not publish a ranking, so the skill does not check that a Gemini
consultant is stronger than the main model. Choose one that is.

Things that differ in Antigravity:

- Settings are in `~/.gemini/consultant.json`.
- The command runs outside the terminal sandbox, because it needs the network and
  your home folder. Antigravity may ask you to approve it.
- Consults also work inside subagents, which send their own conversation.
- `agy` saves every conversation. The skill deletes each consult when it ends. If
  it is interrupted, a copy can stay in `agy conversations list`.
- Tested with Antigravity CLI 1.6.2 on Windows. The desktop app and the IDE use
  the same plugin format but have not been tested.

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

### When Claude consults

While a consultant is set, the plugin adds [short timing guidance](skills/consultant/scripts/guidance.md)
to each new session: consult before substantive work, again before declaring a
task done, and when stuck. Small single-file tasks may still go ahead without a
consult. Ask for one when you want it.

To avoid a permission prompt when Claude starts the skill by itself, add
`"Skill(consultant:consultant)"` to `permissions.allow` in your settings.

Subagents get the same guidance, and send their own conversation instead of the
main one. Each of their consults costs extra. A subagent that may not use the
Skill and Bash tools cannot consult.

If the consultant is weaker than the main model, Claude Code shows a notice at
session start when it reports the main model to plugins. Otherwise the first
consult says so.

### Use the skill without the plugin

Copy `skills/consultant` to `~/.claude/skills/consultant`. This gives you the
command but not the timing guidance or consults from subagents, and the skill's description alone is not a
reliable trigger. Add the text of [guidance.md](skills/consultant/scripts/guidance.md)
to `~/.claude/CLAUDE.md`. The permission rule is then `"Skill(consultant)"`.

## Uninstall

To pause it instead, run `/consultant off`.

1. Remove the plugin. In your shell, run the commands for your tool:

   ```bash
   # Claude Code
   claude plugin uninstall consultant@consultant-skill
   claude plugin marketplace remove consultant-skill

   # Antigravity
   agy plugin uninstall consultant
   ```

2. Delete the settings file, which stays behind: `~/.claude/consultant.json` for
   Claude Code, `~/.gemini/consultant.json` for Antigravity.
3. Remove anything you added yourself: the "Consultant" text in
   `~/.claude/CLAUDE.md`, the `Skill(consultant:consultant)` or
   `Skill(consultant)` permission rule, the `CONSULTANT_MODEL` variable, and the
   folder `~/.claude/skills/consultant` if you copied the skill by hand.
4. Start a new session. One that is already open can still have the skill loaded.

Past advice stays in your conversation history. In Antigravity, an interrupted
consult can also leave a saved copy of the conversation. Look for "The executor is
consulting you now" in `agy conversations list`. Run
`agy conversations clean <id>`, then delete the folder
`~/.gemini/antigravity-cli/brain/<id>`, because `clean` leaves the text there.

## How it works

These are the steps in Claude Code. Antigravity works the same way with its own
conversation log and `agy`.

1. Claude invokes the skill, and `consultant.mjs` finds the session's transcript.
2. It renders the active conversation: the system prompt, user messages, Claude's
   text, tool calls, tool results, and injected context such as `CLAUDE.md`. Up to
   20 of the newest images go with it. Rewound branches, compacted history, and
   thinking are left out.
3. It sends that to the consultant model with `claude -p`, with no tools, no
   customizations, and no saved session. This uses your Claude Code login.
4. The advice returns as tool output, and Claude continues the task.

## Compared with the built-in advisor

This table is about Claude Code.

| | Built-in | This skill |
| :- | :- | :- |
| Reads the full conversation | Yes | Yes, from the transcript file |
| Sees the system prompt | Yes | Yes, when Claude Code recorded it in the transcript |
| Sees tool definitions | Yes | Names and the start of each description, to save tokens |
| Sees images | Not documented | Up to 20 of the newest, 5 MB in total |
| Reviewer instructions | Anthropic's, not published | [Written for this project](skills/consultant/scripts/consultant-prompt.md) |
| Runs | Inside the API request | As a Bash command, visible in the session |
| Conversation too long for the reviewer | Error | Retries once with older tool output shortened and without images |
| Models missing from the pairing table | Not attached | Allowed |
| Consults from subagents | Yes | Yes, with the plugin |
| Model blocked by `availableModels` | Not used | The advice is discarded, but the call is still billed |
| Asks for consent before Fable bills to usage credits | Yes | No, it warns when you choose Fable |
| Counts toward `/usage` session totals | Yes | No, each result shows its own cost |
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
  nowhere else. Secrets in it are not removed. See [PRIVACY.md](PRIVACY.md).

## Develop

```bash
npm test
claude --plugin-dir .
claude plugin validate .
agy plugin validate .
```

The tests use a stand-in for the model, so they make no API calls. The skill
depends on transcript formats that neither tool documents in full. If consults
stop working after an update, look in `skills/consultant/scripts/hosts/` first.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately, as
described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE), whole repository. See [NOTICE](NOTICE) for the copyright notice.
