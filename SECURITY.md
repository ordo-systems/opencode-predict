# Security and sensitive reports

[Report vulnerabilities privately on GitHub](https://github.com/ordo-systems/opencode-predict/security/advisories/new). Do not post exploitable details, secrets, or real conversations in public issues or pull requests.

In the private report, include the affected commit or build, OpenCode version, prediction mode, impact, and a minimal reproduction with synthetic input. Share only the information needed to diagnose the problem.

## Protect your data

- Predict makes no external calls by default. Opt-in [hybrid mode](README.md#modes-and-privacy) can pass conversation excerpts through OpenCode to the selected model. Filters do not redact secrets or guarantee that sensitive content will be excluded.
- The plugin does not save learned word sequences to disk. That does not change what OpenCode or a model provider stores.
- Review logs, screenshots, configuration snippets, and terminal output before sharing. Replace paths, identifiers, credentials, and conversation content with placeholders.
