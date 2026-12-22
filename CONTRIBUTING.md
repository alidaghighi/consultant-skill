# Contributing

Thanks for helping. Bug reports, fixes, and documentation improvements are all
welcome.

## Report a bug or suggest a change

Open an [issue](https://github.com/alidaghighi/consultant-skill/issues). For a
bug, include:

- your operating system, `node --version`, and `claude --version` or `agy --version`
- the main model and the consultant model
- the exact message the skill printed

Do not attach a session transcript. It can contain private code and secrets.
Report security problems as described in [SECURITY.md](SECURITY.md), not in an
issue.

For anything larger than a small fix, open an issue before you write the code.

## Set up

You need Node.js 20 or later, and Claude Code or the Antigravity CLI. There are no packages to install.

```bash
git clone https://github.com/alidaghighi/consultant-skill.git
cd consultant-skill
npm test
```

To try your copy in a real session without installing it:

```bash
claude --plugin-dir .
```

For Antigravity, copy the repository to `.agents/plugins/consultant` in a scratch
workspace and start `agy` there.

A real consult uses your own plan or API credits. The tests do not call a
model.

## Where things are

| Path | Purpose |
| :- | :- |
| `skills/consultant/SKILL.md` | What the agent does when the skill runs |
| `skills/consultant/scripts/consultant.mjs` | Commands and settings, shared by all tools |
| `skills/consultant/scripts/conversation.mjs` | Turns a conversation into text for the consultant |
| `skills/consultant/scripts/hosts/` | One file per tool: finds and reads the conversation, calls the model |
| `skills/consultant/scripts/models.mjs` | Which models may advise which |
| `skills/consultant/scripts/consultant-prompt.md` | Instructions for the consultant |
| `skills/consultant/scripts/guidance.md` | Tells the agent when to consult |
| `hooks/hooks.json`, `hooks.json` | Add the guidance to each session, in Claude Code and Antigravity |
| `.claude-plugin/`, `.antigravity-plugin/` | Plugin manifests |

## Send a pull request

1. Keep it to one change.
2. Add or update a test when you change behavior.
3. Run `npm test`, and `claude plugin validate .` or `agy plugin validate .`.
   A change to shared code needs a try in both tools. Say if you could not.
4. If you change a prompt or the guidance, say which models and tasks you tried
   it on and what happened. The tests cannot check this.
5. Update the README when users will notice the change, and
   [PRIVACY.md](PRIVACY.md) when it changes what is read, sent, or stored.
6. Start the commit subject with a type, such as `feat:`, `fix:`, or `docs:`.

Please do not add dependencies without discussing it first.

## The nightly branch

New features for Claude Code go to `nightly` first. Its version looks like
`0.3.0-nightly.1`. Raise the last number when you push something that users should
get, because Claude Code offers an update only when the version changes. A push to
`nightly` does not run the tests on GitHub, but a pull request to `main` does.

Before you merge it into `main`, set the final version, such as `0.3.0`. A nightly
version on `main` would be published as a normal release.

## Release a version

For maintainers. Raise the version in `package.json`,
`.claude-plugin/plugin.json`, and `.antigravity-plugin/plugin.json`, commit it as
`chore: release vX.Y.Z`, and push to `main`. If the tests pass on Windows, macOS,
and Linux, GitHub Actions creates the tag and the release, with the commit subjects
as notes. A push that does not change the version releases nothing. A push that
changes only the Markdown files in the root folder or the license files does not
run the workflow.

The tests do not call a model. Before a release, try a real consult in each tool
that the change affects. To preview the release notes, run
`DRY_RUN=1 bash .github/release.sh`.

By contributing, you agree that your work is licensed under
[Apache-2.0](LICENSE), and to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
