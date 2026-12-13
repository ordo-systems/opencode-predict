# Changelog

## Unreleased

- Let hybrid follow-up suggestions use the provider, model, and optional variant selected in the OpenCode TUI. Keep local templates when no session model is available. Offline remains the default; fixed model selection is still supported.

## 0.1.0 — 2026-12-13

- Complete English and Russian words in the OpenCode terminal prompt, with session-local learning.
- Suggest follow-ups using local rules by default, with optional model-backed suggestions in hybrid mode.
- Accept visible suggestions into the editable draft with `Tab` and view counters with `/predict-stats`.
