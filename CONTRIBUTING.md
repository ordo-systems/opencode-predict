# Contributing

Keep each issue or pull request focused on one problem. For bugs, describe the expected and actual behavior, the exact commit or build, OpenCode version, OS, prediction mode, and any plugins competing for `Tab`. Give the shortest prompt and key sequence that reproduces the problem, using invented text. Do not post real prompts, replies, credentials, local paths, or unreviewed logs or screenshots. Use the [private reporting guidance](SECURITY.md) for security issues.

## Checks

Use Bun 1.4.5. From the repository root:

```sh
bun test
bun run build
bun run check:package
```

The package check exercises the unpacked build offline. For editor, keybinding, or session changes, also try the [local OpenCode smoke check](README.md#install). Unit tests and the package check do not verify a live terminal. Use synthetic fixtures and a stub generator for hybrid behavior; a real provider call is not required.

## Pull requests

- Branch from `master` with a descriptive prefix: `fix/`, `feature/`, `chore/`, or `test/`.
- Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for the PR title and squash commit message, for example `fix: preserve word suggestions`.
- Add a focused regression test for behavior changes when practical. Update both READMEs and [Unreleased](CHANGELOG.md#unreleased) for user-visible changes.
- Explain the behavior change and any compatibility, privacy, or data-license impact. List exact checks run, results, and what was not checked.

Standard PRs require a passing `build-and-test` check and at least one approval from someone other than the author. The latest push must be approved by someone other than the person who pushed it. Repository owners may make exceptions.

Contribute only material you are allowed to redistribute. Original contributions are under the project's [MIT license](LICENSE); retain existing notices and identify any third-party code or data. See [AGENTS.md](AGENTS.md) for repository rules and [RELEASING.md](RELEASING.md) for build artifacts and release preparation.
