# Build artifacts and releases

## Try a build

With Bun 1.4.5, run these commands from the repository root:

```sh
bun test
bun run build
bun run check:package
```

The build produces `dist/opencode-predict-0.1.0.tgz` and `dist/opencode-predict-0.1.0.tgz.sha256`. The package check exercises an unpacked build offline.

Only download `opencode-predict-package` from this repository's [GitHub Actions runs](https://github.com/ordo-systems/opencode-predict/actions) after verifying that the run was triggered by a push to `master` and that `build-and-test` passed for the intended commit. Do not install artifacts from untrusted pull requests; they are not releases. Compare the archive's SHA-256 digest with the accompanying `.sha256` file. A match checks integrity, not the origin or trustworthiness of the artifact.

Unpack the `.tgz` and point `cli.json` at the extracted `package/` directory, not the archive or its parent. See [installation](README.md#install) for the file URL format and terminal smoke check.

The version in a build filename does not imply a published GitHub Release or registry package. CI builds artifacts; it does not publish releases.

## Future releases

While the project is pre-1.0, use patch versions for compatible fixes and minor versions for features or incompatible changes. Call out incompatible changes explicitly.

1. Prepare a reviewed change against `master`: bump the package version, move the relevant [Unreleased notes](CHANGELOG.md#unreleased) into a versioned section, and document compatibility changes or migration steps.
2. Verify the selected commit with the checks above and a local smoke check from the extracted package. Review the archive for required notices and data licenses, and the archive and public history for unintended files or sensitive content.
3. If approved, manually tag the verified commit with its `v`-prefixed version and create the matching GitHub Release with the tested archive, checksum, and release notes. Do not replace assets under a published version with a different build.
