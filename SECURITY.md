# Security

## Report a vulnerability

Do not open a public issue. Use GitHub's
[private report form](https://github.com/alidaghighi/consultant-skill/security/advisories/new).
If the form is not available, contact the maintainer privately through
<https://github.com/alidaghighi>.

Describe the problem, how to reproduce it, and what an attacker could gain.
Remove secrets and private code from anything you attach. This project is
maintained in spare time, so there is no guaranteed response time.

Report problems in Claude Code itself to Anthropic.

## Supported versions

Only the latest commit on `main` gets fixes. To update:

```bash
claude plugin update consultant@consultant-skill
```

## What the plugin can do

- It runs a Node.js script on your computer with your permissions: at the start
  of each session, to add the timing guidance, and when the skill is used.
- The skill pre-approves only that script. Claude can run it without asking while
  the skill is active.
- The script starts Claude Code to reach the consultant model, with tools,
  MCP servers, and customizations turned off. The consultant can only return text.
- It has no third-party packages.

## Known risks

- **Prompt injection.** The consultant reads the whole conversation, including
  web pages and files that Claude opened. Hostile text there could influence the
  advice. The consultant is told to treat the conversation as data, and Claude is
  told that advice grants no permissions, but instructions like these are not a
  guarantee. Keep Claude Code's permission prompts on for risky actions.
- **Secrets in the conversation.** Anything Claude has read or printed in the
  session is sent to the consultant model. See [PRIVACY.md](PRIVACY.md).
