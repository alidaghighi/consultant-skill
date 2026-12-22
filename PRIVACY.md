# Privacy

The maintainer of this project receives no data from you. The plugin has no
server, analytics, or tracking of its own.

## What it reads

- **The current session's transcript**, which Claude Code stores under
  `~/.claude/projects/` and Antigravity under `~/.gemini/`. It is read when you or
  the agent consult, and when you view or set the consultant model.
- **A subagent's transcript** in Claude Code, when that subagent consults.
- **Its settings file**, `~/.claude/consultant.json` or
  `~/.gemini/consultant.json`.

If you set `CLAUDE_CONFIG_DIR`, that folder is used instead of `~/.claude`.

## What it sends, and where

Each consult sends the active conversation to the model you chose, through Claude
Code or Antigravity and the account or provider you set up there. That includes:

- your messages and the agent's replies
- tool calls and their results, such as file contents and command output
- context that the tool added, such as `CLAUDE.md` and, on some accounts, your
  email address
- in Claude Code, the system prompt, the start of each tool's description, and up
  to 20 of the newest images

It leaves out the model's thinking. It does **not** detect or remove secrets, so a password or key that appeared in the conversation is sent too.

Your main model has normally received the same content already. A consult sends it
again, possibly to a different model with different data retention rules. The
terms of your provider apply. For Anthropic, see
[Claude Code data usage](https://code.claude.com/docs/en/data-usage). For
Antigravity, see [its documentation](https://antigravity.google/docs/overview/).
Both tools may also collect their own usage data, as they do in any session.

## What it stores

- **Your settings**, in the file named above: the model and the optional limit.
- **The advice**, as part of your normal transcript.

In Claude Code, the separate consultant session is not saved to disk. Antigravity
saves it, with a full copy of the conversation, and the plugin deletes it when the
consult ends. It warns you if that fails. If the consult is interrupted, the copy
can stay without a warning. To find and
delete it, follow [Uninstall](README.md#uninstall) in the README. The `clean` command
alone leaves the text on disk.

## Your choices

- Nothing is sent until you choose a model. `/consultant off` stops consults.
- To control when a consult happens in Claude Code, remove any `Skill(consultant:consultant)`
  permission rule. Unless your permission mode approves it, Claude Code then asks
  before Claude starts the skill by itself.
- To remove everything, follow [Uninstall](README.md#uninstall) in the README.
