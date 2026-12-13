# Build artifacts and releases

## Try a build

With Bun 1.4.5, run these commands from the repository root:

```sh
bun test
bun run build
bun run check:package
```

The build produces `dist/opencode-predict-<version>.tgz` and `dist/opencode-predict-<version>.tgz.sha256`, using the version in `package.json`. The package check exercises an unpacked build offline.

Only download `opencode-predict-package` from this repository's [GitHub Actions runs](https://github.com/ordo-systems/opencode-predict/actions) after verifying that the run was triggered by a push to `master` and that `build-and-test` passed for the intended commit. Do not install artifacts from untrusted pull requests; they are not releases. Compare the archive's SHA-256 digest with the accompanying `.sha256` file. A match checks integrity, not the origin or trustworthiness of the artifact.

Unpack the `.tgz` and point `cli.json` at the extracted `package/` directory, not the archive or its parent. See [installation](README.md#install) for the file URL format and terminal smoke check.

A CI artifact is not a GitHub Release. Use [GitHub Releases](https://github.com/ordo-systems/opencode-predict/releases) for published packages. There is no npm publishing or automatic plugin upgrade.

## Initial release

The initial `v0.1.0` release is handled manually from `master` commit `c6c8c7f`.

## Future releases

Once release automation is enabled, use the process below. While the project is pre-1.0, use patch versions for compatible fixes and minor versions for features or incompatible changes. Call out incompatible changes explicitly.

1. Prepare a reviewed PR that increases the SemVer version in `package.json`, moves the relevant [Unreleased notes](CHANGELOG.md#unreleased) into a versioned section, and documents any migration steps. Review the package contents and try the extracted package in OpenCode before merging.
2. Merge into `master` after the required CI checks pass. Automatic publication runs only on a push to `master` that increases the package version, and only after `build-and-test` passes for that commit. Pull request runs and pushes with an unchanged version do not publish a release.
3. The GitHub Release uses the matching `v`-prefixed tag and carries the exact `.tgz` and `.tgz.sha256` from the successful build, not a rebuild. Do not replace assets under a published version with a different build.

### Recover a failed release

The release design stages both files on an unpublished draft targeting the verified commit SHA. There is no preliminary tag: publishing the draft creates the version tag, and publication happens only after both file digests have been verified. An existing tag or release (including a draft) stops automation. If `master` has advanced, the job fails whether or not staging has started. Any draft already created stays unpublished for maintainer review.

Check whether the release is missing, a draft, or already public. Verify that the tag, if present, points to the exact commit from the original successful `master` build. Retrieve the two files from that build, verify the archive against its checksum, and compare the SHA-256 digest of each attached file (archive and checksum file) with its original. Only then may a maintainer add missing files from that build and publish a draft that targets the verified commit. Never move or overwrite a tag or replace published assets.

Rerun the publish job only if no draft or tag was created and the original commit is still the tip of `master`. If integrity cannot be established, leave the release unpublished and use a new version.
