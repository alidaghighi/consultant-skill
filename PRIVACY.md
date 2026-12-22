# Privacy

The maintainer of this project receives no data from you. The plugin has no
server, analytics, or tracking of its own.

## What it reads

- **The current session's transcript**, which Claude Code stores under
  `~/.claude/projects/`. It is read when you or Claude consult, and when you view
  or set the consultant model.
- **Its settings file**, `~/.claude/consultant.json`.

If you set `CLAUDE_CONFIG_DIR`, that folder is used instead of `~/.claude`.

## What it sends, and where

Each consult sends the active conversation to the model you chose, through Claude
Code and the account or provider you set up there. That includes:

- your messages and Claude's replies
- tool calls and their results, such as file contents and command output
- context that Claude Code added, such as `CLAUDE.md` and, on some accounts, your
  email address

It leaves out images and Claude's thinking. It does **not** detect or remove
secrets, so a password or key that appeared in the conversation is sent too.

Your main model has normally received the same content already. A consult sends it
again, possibly to a different model with different data retention rules. The
terms of your provider apply. For Anthropic, see
[Claude Code data usage](https://code.claude.com/docs/en/data-usage). Claude Code
may also collect its own usage data, as it does in any session.

## What it stores

- **Your settings**, in `~/.claude/consultant.json`: the model and the optional
  limit.
- **The advice**, as part of your normal Claude Code transcript.

The separate consultant session is not saved to disk.

## Your choices

- Nothing is sent until you choose a model. `/consultant off` stops consults.
- To control when a consult happens, remove any `Skill(consultant:consultant)`
  permission rule. Unless your permission mode approves it, Claude Code then asks
  before Claude starts the skill by itself.
- To remove everything, run
  `claude plugin uninstall consultant@consultant-skill` and delete
  `~/.claude/consultant.json`.
