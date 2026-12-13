import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { publish, releaseAssets, releaseTarget, releaseVersion } from "../scripts/release.js"

const sha = "a".repeat(40)
const before = "b".repeat(40)
const version = "0.1.1"
const repo = "ordo-systems/opencode-predict"
const ref = "refs/heads/master"
const env = { GITHUB_EVENT_NAME: "push", GITHUB_REPOSITORY: repo, GITHUB_REF: ref, GITHUB_SHA: sha }
const push = { repository: { full_name: repo }, ref, after: sha, before, created: false, deleted: false, forced: false }

test("release eligibility requires the exact canonical non-forced master push", () => {
  expect(releaseTarget(env, push)).toEqual({ before, sha })
  expect(releaseTarget({ ...env, GITHUB_EVENT_NAME: "pull_request" }, push)).toBeNull()
  expect(releaseTarget({ ...env, GITHUB_REPOSITORY: "someone/fork" }, push)).toBeNull()
  expect(releaseTarget({ ...env, GITHUB_REF: "refs/heads/feature/bump" }, push)).toBeNull()
  for (const field of ["forced", "created", "deleted"]) {
    expect(releaseTarget(env, { ...push, [field]: true })).toBeNull()
  }
  expect(() => releaseTarget(env, { ...push, after: before })).toThrow("push SHA")
})

test("release eligibility accepts only two nonzero SHAs of the same Git hash length", () => {
  for (const length of [40, 64]) {
    const after = "a".repeat(length)
    const before = "b".repeat(length)
    const zero = "0".repeat(length)
    const context = { ...env, GITHUB_SHA: after }
    const event = { ...push, before, after }
    expect(releaseTarget(context, event)).toEqual({ before, sha: after })
    expect(() => releaseTarget(context, { ...event, before: zero })).toThrow("previous master SHA is missing")
    expect(() => releaseTarget({ ...context, GITHUB_SHA: zero }, { ...event, after: zero })).toThrow("checked SHA is missing")
    expect(() => releaseTarget(context, { ...event, before: `${before}b` })).toThrow("invalid previous master SHA")
  }
  expect(() => releaseTarget(env, { ...push, before: "b".repeat(64) })).toThrow("Git SHA lengths differ")
})

test("only explicit forward SemVer changes above the manual baseline qualify", () => {
  expect(releaseVersion("0.1.0", "0.1.0")).toBeNull()
  expect(releaseVersion("0.0.9", "0.1.0")).toBeNull()
  expect(releaseVersion("0.2.0", "0.1.1")).toBeNull()
  expect(releaseVersion("0.1.1+one", "0.1.1+two")).toBeNull()
  expect(releaseVersion("0.1.9", "0.1.10")).toEqual({ version: "0.1.10", prerelease: false })
  expect(releaseVersion("0.1.1-beta.9", "0.1.1-beta.10")).toEqual({ version: "0.1.1-beta.10", prerelease: true })
  expect(releaseVersion("0.1.1-rc.1", "0.1.1")).toEqual({ version: "0.1.1", prerelease: false })
  for (const invalid of ["01.1.1", "0.1.1-01", "v0.1.1", "0.1.1\nx=1", "0.1"]) {
    expect(() => releaseVersion("0.1.0", invalid)).toThrow("invalid package SemVer")
  }
})

test("release consumes only the checked package pair with the right digest and version", async () => {
  const dir = await mkdtemp(join(tmpdir(), "predict-release-test-"))
  const filename = "opencode-predict-0.1.1.tgz"
  const writePair = async (version) => {
    const bytes = await new Bun.Archive({
      "package/package.json": JSON.stringify({ name: "opencode-predict", version }),
    }, { compress: "gzip" }).bytes()
    await Bun.write(join(dir, filename), bytes)
    const hex = new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
    const digest = `${hex}  ${filename}\n`
    await Bun.write(join(dir, `${filename}.sha256`), digest)
    return { bytes, digest }
  }
  try {
    const { bytes, digest } = await writePair("0.1.1")
    const actual = await releaseAssets(dir, version)
    expect(actual.map(({ name }) => name)).toEqual([filename, `${filename}.sha256`])
    expect(actual[0].bytes).toEqual(bytes)
    expect(new TextDecoder().decode(actual[1].bytes)).toBe(digest)
    await Bun.write(join(dir, filename), "mutated")
    await expect(releaseAssets(dir, version)).rejects.toThrow("artifact checksum mismatch")
    await writePair("0.1.0")
    await expect(releaseAssets(dir, version)).rejects.toThrow("artifact package version")
    await Bun.write(join(dir, "extra.txt"), "not a release asset")
    await expect(releaseAssets(dir, version)).rejects.toThrow("expected exactly the tarball and its checksum")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

const assets = [
  { name: "opencode-predict-0.1.1.tgz", bytes: new Uint8Array([1, 2]) },
  { name: "opencode-predict-0.1.1.tgz.sha256", bytes: new Uint8Array([3, 4]) },
]
const candidate = { sha, version, prerelease: false, assets }

function fakeGitHub({ heads = [sha, sha, sha], releases = [], tagChecks = [], tagSha = sha, failUpload, badDigest } = {}) {
  const writes = []
  const uploaded = []
  const api = async (path, method = "GET", data, bytes) => {
    if (method !== "GET") writes.push({ path, method, data, bytes })
    if (path === "/git/ref/heads/master") return { object: { sha: heads.shift() } }
    if (path === "/releases?per_page=100&page=1") return releases
    if (path === "/git/matching-refs/tags/v0.1.1") {
      return [{ ref: tagChecks.shift() ? "refs/tags/v0.1.1" : "refs/tags/v0.1.10" }]
    }
    if (path === "/releases" && method === "POST") return { id: 17, ...data }
    if (path.startsWith("/releases/17/assets?name=") && method === "POST") {
      const name = decodeURIComponent(path.split("=")[1])
      if (name === failUpload) throw new Error("asset upload failed")
      const digest = name === badDigest ? "corrupted" : createHash("sha256").update(bytes).digest("hex")
      const asset = { name, state: "uploaded", digest: `sha256:${digest}` }
      uploaded.push(asset)
      return asset
    }
    if (path === "/releases/17/assets" && method === "GET") return uploaded
    if (path === "/git/ref/tags/v0.1.1") return { ref: "refs/tags/v0.1.1", object: { sha: tagSha } }
    if (path === "/releases/17" && method === "PATCH") return { draft: false, tag_name: "v0.1.1" }
    throw new Error(`Unexpected mock request: ${method} ${path}`)
  }
  return { api, writes }
}

test("release only makes its own draft public after attaching the exact build assets", async () => {
  const { api, writes } = fakeGitHub()
  expect(await publish(candidate, api)).toBe("v0.1.1")
  expect(writes.map(({ method, path }) => [method, path])).toEqual([
    ["POST", "/releases"],
    ["POST", "/releases/17/assets?name=opencode-predict-0.1.1.tgz"],
    ["POST", "/releases/17/assets?name=opencode-predict-0.1.1.tgz.sha256"],
    ["PATCH", "/releases/17"],
  ])
  expect(writes[0].data).toMatchObject({ tag_name: "v0.1.1", target_commitish: sha, draft: true })
  expect(writes[1].bytes).toBe(assets[0].bytes)
  expect(writes[2].bytes).toBe(assets[1].bytes)
  expect(writes[3].data).toEqual({ draft: false })
})

test("stale master fails before drafting or publishing", async () => {
  const stale = fakeGitHub({ heads: [before] })
  await expect(publish(candidate, stale.api)).rejects.toThrow("master advanced")
  expect(stale.writes).toEqual([])
  const queued = fakeGitHub({ heads: [sha, before] })
  await expect(publish(candidate, queued.api)).rejects.toThrow("master advanced")
  expect(queued.writes).toEqual([])
  const advanced = fakeGitHub({ heads: [sha, sha, before] })
  await expect(publish(candidate, advanced.api)).rejects.toThrow("master advanced")
  expect(advanced.writes.map(({ method }) => method)).toEqual(["POST", "POST", "POST"])
})

test("existing drafts and tags are never clobbered, even if a tag appears after upload", async () => {
  const draft = fakeGitHub({ releases: [{ tag_name: "v0.1.1", draft: true }] })
  await expect(publish(candidate, draft.api)).rejects.toThrow("already has a GitHub Release or draft")
  expect(draft.writes).toEqual([])
  const tag = fakeGitHub({ tagChecks: [true] })
  await expect(publish(candidate, tag.api)).rejects.toThrow("tag already exists")
  expect(tag.writes).toEqual([])
  const raced = fakeGitHub({ tagChecks: [false, true] })
  await expect(publish(candidate, raced.api)).rejects.toThrow("tag already exists")
  expect(raced.writes.map(({ method }) => method)).toEqual(["POST", "POST", "POST"])
})

test("partial upload or mismatched server digest leaves only a draft", async () => {
  const name = assets[1].name
  for (const [options, error] of [[{ failUpload: name }, "asset upload failed"], [{ badDigest: name }, "uploaded asset digest mismatch"]]) {
    const { api, writes } = fakeGitHub(options)
    await expect(publish(candidate, api)).rejects.toThrow(error)
    expect(writes.map(({ method, path }) => [method, path])).toEqual([
      ["POST", "/releases"],
      ["POST", "/releases/17/assets?name=opencode-predict-0.1.1.tgz"],
      ["POST", "/releases/17/assets?name=opencode-predict-0.1.1.tgz.sha256"],
    ])
  }
})

test("published tag must resolve to the checked commit", async () => {
  const { api, writes } = fakeGitHub({ tagSha: before })
  await expect(publish(candidate, api)).rejects.toThrow("published tag points at the wrong commit")
  expect(writes.at(-1).method).toBe("PATCH")
})
