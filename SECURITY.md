# Security

## Report a vulnerability

Do not open a public issue. Use GitHub's
[private report form](https://github.com/alidaghighi/consultant-skill/security/advisories/new).
If the form is not available, contact the maintainer privately through
<https://github.com/alidaghighi>.

Describe the problem, how to reproduce it, and what an attacker could gain.
Remove secrets and private code from anything you attach. This project is
maintained in spare time, so there is no guaranteed response time.

Report problems in Claude Code to Anthropic, and in Antigravity to Google.

## Supported versions

Only the latest commit on `main` gets fixes. To update:

```bash
claude plugin update consultant@consultant-skill
agy plugin install https://github.com/alidaghighi/consultant-skill
```

## What the plugin can do

- It runs a Node.js script on your computer with your permissions: at the start
  of each session, to add the timing guidance, and when the skill is used. In Claude
  Code it also runs at the start of each subagent.
- In Claude Code, the skill pre-approves only that script. Claude can run it
  without asking while the skill is active.
- In Antigravity, the script runs **outside the terminal sandbox**, because it
  needs the network and your home folder. Antigravity's permission rules decide
  whether it asks you first.
- The script starts Claude Code or `agy` to reach the consultant model. Claude Code
  runs with all tools, MCP servers, and customizations turned off. `agy` runs a
  temporary agent with an empty tool list. Antigravity still gives that agent
  `manage_task`, which manages background tasks. In a test, Antigravity refused to
  let it touch another conversation's task. See the known risks below.
- In Antigravity, it deletes the conversation that each consult creates, by its ID,
  and warns you if a copy may remain.
- It has no third-party packages.

## Known risks

- **Prompt injection.** The consultant reads the whole conversation, including
  web pages, files, and, in Claude Code, images that the agent opened. Hostile text there could influence the
  advice. The consultant is told to treat the conversation as data, and the agent is
  told that advice grants no permissions, but instructions like these are not a
  guarantee. Keep permission prompts on for risky actions.
- **In Antigravity, the tool guard acts after the call.** The consultant can call
  `manage_task`, and in a test it did so when its input told it to. The plugin then
  discards the advice, but it does not prevent the call. No Antigravity setting was
  found that removes this tool. In Claude Code the consultant has no tools.
- **Secrets in the conversation.** Anything the agent has read or printed in the
  session is sent to the consultant model. See [PRIVACY.md](PRIVACY.md).
