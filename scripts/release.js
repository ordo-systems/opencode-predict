import assert from "node:assert/strict"
import { appendFile, lstat, readdir } from "node:fs/promises"
import { join } from "node:path"

const repo = "ordo-systems/opencode-predict"
const master = "refs/heads/master"
const packageName = "opencode-predict"
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const commit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export function releaseTarget(env, push) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REPOSITORY: repository, GITHUB_REF: ref, GITHUB_SHA: sha } = env
  if (event !== "push" || repository !== repo || ref !== master) return null
  if (push.created !== false || push.deleted !== false || push.forced !== false) return null
  assert.equal(push.repository?.full_name, repo, "push repository")
  assert.equal(push.ref, master, "push ref")
  assert.equal(push.after, sha, "push SHA")
  assert.match(sha, commit, "invalid checked SHA")
  assert.match(push.before, commit, "invalid previous master SHA")
  assert.equal(push.before.length, sha.length, "Git SHA lengths differ")
  const zero = "0".repeat(sha.length)
  assert.notEqual(sha, zero, "checked SHA is missing")
  assert.notEqual(push.before, zero, "previous master SHA is missing")
  return { before: push.before, sha }
}

function parseVersion(version) {
  const match = typeof version === "string" && semver.exec(version)
  assert(match && match[0] === version && !match[4]?.split(".").some((part) => /^0\d+$/.test(part)), "invalid package SemVer")
  return { version, prerelease: Boolean(match[4]) }
}

export function releaseVersion(previous, current) {
  parseVersion(previous)
  const candidate = parseVersion(current)
  // v0.1.0 and lower are outside automatic publishing, including prereleases.
  return Bun.semver.order(current, "0.1.0") > 0 && Bun.semver.order(current, previous) > 0 ? candidate : null
}

export async function releaseAssets(directory, version) {
  parseVersion(version)
  const file = `${packageName}-${version}.tgz`
  const checksum = `${file}.sha256`
  assert.deepEqual((await readdir(directory)).sort(), [file, checksum], "expected exactly the tarball and its checksum")
  const assets = []
  for (const name of [file, checksum]) {
    const path = join(directory, name)
    assert((await lstat(path)).isFile(), `${name} must be a regular file`)
    assets.push({ name, bytes: await Bun.file(path).bytes() })
  }
  const [tarball, digest] = assets
  const sha256 = Bun.CryptoHasher.hash("sha256", tarball.bytes, "hex")
  assert.equal(new TextDecoder().decode(digest.bytes), `${sha256}  ${file}\n`, "artifact checksum mismatch")
  const manifest = (await new Bun.Archive(tarball.bytes).files()).get("package/package.json")
  assert(manifest, "artifact package manifest is missing")
  const packed = await manifest.json()
  assert.equal(packed.name, packageName, "artifact package name")
  assert.equal(packed.version, version, "artifact package version does not match the checked commit")
  return assets
}

function githubApi(token) {
  assert(token, "missing GitHub job token")
  return async (path, method = "GET", data, bytes) => {
    const host = bytes ? "uploads.github.com" : "api.github.com"
    const response = await fetch(`https://${host}/repos/${repo}${path}`, {
      method,
      redirect: "error",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": bytes ? "application/octet-stream" : "application/json",
      },
      body: bytes ?? (data === undefined ? undefined : JSON.stringify(data)),
    })
    if (!response.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${response.status}`)
    return response.json()
  }
}

export async function publish({ sha, version, prerelease, assets }, api) {
  const tag = `v${version}`
  const ref = `refs/tags/${tag}`
  const encoded = encodeURIComponent(tag)
  const assertCurrent = async () => {
    assert.equal((await api("/git/ref/heads/master")).object.sha, sha, "master advanced; inspect any draft before retrying")
  }
  const assertTagAbsent = async () => {
    const refs = await api(`/git/matching-refs/tags/${encoded}`)
    assert(Array.isArray(refs), "invalid GitHub refs response")
    assert(!refs.some((match) => match.ref === ref), `${tag} tag already exists`)
  }
  await assertCurrent()

  // Listing with the write token includes existing drafts, even without tags.
  for (let page = 1; ; page++) {
    const releases = await api(`/releases?per_page=100&page=${page}`)
    assert(Array.isArray(releases), "invalid GitHub releases response")
    assert(!releases.some((release) => release.tag_name === tag), `${tag} already has a GitHub Release or draft`)
    if (releases.length < 100) break
  }
  await assertTagAbsent()
  await assertCurrent()

  // Let GitHub create the tag on publication, never before all assets are verified.
  const draft = await api("/releases", "POST", {
    tag_name: tag, target_commitish: sha, name: tag, draft: true, prerelease, generate_release_notes: true,
  })
  assert(Number.isSafeInteger(draft.id) && draft.id > 0 && draft.draft === true && draft.tag_name === tag, "unexpected GitHub draft")
  assert.equal(draft.target_commitish, sha, "draft points at the wrong commit")
  for (const { name, bytes } of assets) {
    const asset = await api(`/releases/${draft.id}/assets?name=${encodeURIComponent(name)}`, "POST", undefined, bytes)
    assert(asset.name === name && asset.state === "uploaded", "incomplete GitHub asset upload")
  }
  const uploaded = await api(`/releases/${draft.id}/assets`)
  assert(Array.isArray(uploaded) && uploaded.length === assets.length, "unexpected GitHub draft assets")
  for (const { name, bytes } of assets) {
    const asset = uploaded.find((asset) => asset.name === name)
    assert(asset?.state === "uploaded", `GitHub draft is missing uploaded asset ${name}`)
    assert.equal(asset.digest, `sha256:${Bun.CryptoHasher.hash("sha256", bytes, "hex")}`, `uploaded asset digest mismatch: ${name}`)
  }
  await assertCurrent()
  await assertTagAbsent()
  const release = await api(`/releases/${draft.id}`, "PATCH", { draft: false })
  assert(release.draft === false && release.tag_name === tag, "unexpected published GitHub Release")
  const published = await api(`/git/ref/tags/${encoded}`)
  assert.equal(published.ref, ref, "unexpected published tag")
  assert.equal(published.object.sha, sha, "published tag points at the wrong commit")
  return tag
}

function git(...args) {
  const result = Bun.spawnSync(["git", ...args], { stderr: "inherit" })
  assert.equal(result.exitCode, 0, `git ${args.join(" ")} failed`)
  return result.stdout.toString().trim()
}

async function main(mode, directory) {
  assert(mode === "plan" || mode === "publish", "expected plan or publish")
  assert.equal(process.env.GITHUB_ACTIONS, "true", "release CLI only runs in GitHub Actions")
  const target = releaseTarget(process.env, await Bun.file(process.env.GITHUB_EVENT_PATH).json())
  if (!target) return console.log("Not a canonical master push; skipping release.")
  assert.equal(git("rev-parse", "HEAD"), target.sha, "checkout is not the checked master SHA")
  git("merge-base", "--is-ancestor", target.before, target.sha)
  const versionAt = (sha) => JSON.parse(git("show", `${sha}:package.json`)).version
  const candidate = releaseVersion(versionAt(target.before), versionAt(target.sha))
  if (!candidate) return console.log("No automatic release version increase.")
  assert.match(process.env.BUILD_ARTIFACT_ID ?? "", /^[1-9]\d*$/, "missing immutable build artifact ID")
  if (mode === "plan") {
    await appendFile(process.env.GITHUB_OUTPUT, "ready=true\n")
    console.log(`Release candidate: v${candidate.version}`)
  } else {
    const assets = await releaseAssets(directory, candidate.version)
    const tag = await publish({ ...target, ...candidate, assets }, githubApi(process.env.GH_TOKEN))
    console.log(`Published ${tag}`)
  }
}

if (import.meta.main) await main(...process.argv.slice(2))
