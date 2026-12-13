# OpenCode Predict

[Русский](README.ru.md)

OpenCode Predict is a terminal plugin for OpenCode 2.5.1. It completes English and Russian words as you type and can suggest a follow-up after a successful reply. Press `Tab` to put a visible suggestion into the draft. It never submits the draft.

## Install

Download the `.tgz` and matching `.tgz.sha256` from [GitHub Releases](https://github.com/ordo-systems/opencode-predict/releases). Compare the archive's SHA-256 digest with the checksum file before unpacking it, then use the extracted `package/` directory. You can also use a local clone instead.

Add the directory's absolute file URL to the existing `plugins` array in `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["file:///absolute/path/to/opencode-predict"]
}
```

Keep the other entries and use `/reload` in OpenCode. In the normal prompt, type `комми` and press `Tab` when the suggestion appears. The draft should read `коммит`; you do not need to send it. If `Tab` conflicts with Ghost, Quill, or another completion plugin, temporarily disable the other plugin. To disable Predict, remove only its entry and use `/reload` again.

## Modes and privacy

**`offline` (default):** Predict makes no external calls. Word completion uses bundled dictionaries, not a model. After repeated word sequences in eligible messages, Predict can also suggest the next word. It keeps this learning in memory for up to 16 sessions and does not backfill chat history or write learned data to disk. Offline follow-ups use a small set of rules, so often there is no suggestion. This setting does not change how OpenCode handles regular chat requests.

**Hybrid (opt-in):** To let a model suggest a follow-up when no local rule matches, replace only the Predict entry in `plugins` with:

```json
{
  "package": "file:///absolute/path/to/opencode-predict",
  "options": {
    "mode": "hybrid",
    "providerID": "your-provider",
    "modelID": "your-model"
  }
}
```

Predict can send up to 480 characters each from the relevant user message and one plain-text block of the assistant reply to the configured model through OpenCode. Both IDs are required; a provider name does not guarantee local inference, and calls may cost money. Word completion stays local. There is no `local-llm` mode. Filters are not secret detection or redaction; stay offline if the excerpts must not be sent to a model.

## When suggestions appear

Predict works at the end of the draft in the focused, normal prompt, not in shell mode or child sessions. A follow-up needs an empty prompt after a successful exchange with eligible prose. For example, a user message with attachments is ineligible. Typing or switching sessions dismisses the follow-up. `/predict-stats` shows the mode and counters for learning, suggestions, acceptance, failures, and cancellations, not token usage.

Predict depends on OpenCode's terminal editor and session events. A host update can break suggestions or `Tab` handling. When reporting problems, include the exact host version and a synthetic example; see [Contributing](https://github.com/ordo-systems/opencode-predict/blob/master/CONTRIBUTING.md) and [Security](https://github.com/ordo-systems/opencode-predict/blob/master/SECURITY.md).

## License and credits

The plugin is [MIT licensed](LICENSE). The bundled FrequencyWords lists are [CC BY-SA 4.0](data/CC-BY-SA-4.0.txt); see [data provenance](data/README.md).

Ozan Dogrultan's [OpenCode Ghost](https://github.com/ozandogrultan/opencode-ghost) inspired next-prompt suggestions in the composer, and his [OpenCode Quill](https://github.com/ozandogrultan/opencode-quill/tree/7832965a20e0175f4c9981919fc36e8676349207) inspired prose masking and n-gram backoff for word completion. Both projects use the same [MIT notice](data/Quill-MIT.txt).
