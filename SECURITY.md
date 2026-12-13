# Security and sensitive reports

[Report vulnerabilities privately on GitHub](https://github.com/ordo-systems/opencode-predict/security/advisories/new). Do not post exploitable details, secrets, or real conversations in public issues or pull requests.

In the private report, include the affected commit or build, OpenCode version, prediction mode, impact, and a minimal reproduction with synthetic input. Share only the information needed to diagnose the problem.

## Protect your data

- Predict makes no external calls by default. Opt-in [hybrid mode](README.md#modes-and-privacy) can send short excerpts from one user message and one assistant reply in a separate call, not the full chat. With `model: "session"`, Predict follows the provider and model IDs selected in the TUI, but OpenCode 2.5.1's experimental generation API resolves them using the server's base configuration. Project-specific endpoint overrides may not apply, so excerpts can reach a different endpoint even when the IDs match. Filters do not redact secrets. Stay offline if you are unsure where excerpts would go or cannot share them.
- The plugin does not save learned word sequences to disk. That does not change what OpenCode or a model provider stores.
- Review logs, screenshots, configuration snippets, and terminal output before sharing. Replace paths, identifiers, credentials, and conversation content with placeholders.
