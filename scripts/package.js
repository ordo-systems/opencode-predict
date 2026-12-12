import assert from "node:assert/strict"
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { $ } from "bun"
import manifest from "../package.json"

const filename = `${manifest.name}-${manifest.version}.tgz`
const tarball = join("dist", filename)
const checksum = `${tarball}.sha256`
const sha256 = (bytes) => Bun.CryptoHasher.hash("sha256", bytes, "hex")
const checksumLine = (bytes) => `${sha256(bytes)}  ${filename}\n`
// Pinned uncompressed upstream digests documented in data/README.md.
const corpora = {
  "data/en.txt.gz": "5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458",
  "data/ru.txt.gz": "6095f507cc167488ec66ada5a85ac50433503a08ad24a07c6eabdf54352c4e7f",
}

async function build() {
  await mkdir("dist", { recursive: true })
  await $`bun pm pack --ignore-scripts --destination dist`
  await Bun.write(checksum, checksumLine(await Bun.file(tarball).arrayBuffer()))
}

async function check() {
  const bytes = await Bun.file(tarball).arrayBuffer()
  assert.equal(await Bun.file(checksum).text(), checksumLine(bytes), "tarball checksum")

  const archive = new Bun.Archive(bytes)
  const files = await archive.files()
  const root = ["LICENSE", "README.md", "README.ru.md", "package.json", "tui.js", "predict.js", "followup.js", "words.js"]
  const data = ["data/CC-BY-SA-4.0.txt", "data/Quill-MIT.txt", "data/README.md", "data/jargon.txt", ...Object.keys(corpora)]
  assert.deepEqual([...files.keys()].sort(), [...root, ...data].map((file) => `package/${file}`).sort())
  for (const [file, digest] of Object.entries(corpora)) {
    const uncompressed = Bun.gunzipSync(await files.get(`package/${file}`).arrayBuffer())
    assert.equal(sha256(uncompressed), digest, `${file} uncompressed SHA-256`)
  }

  const dir = await mkdtemp(join(tmpdir(), "opencode-predict-"))
  try {
    await archive.extract(dir)
    const pkg = join(await realpath(dir), "package")
    const packed = await Bun.file(join(pkg, "package.json")).json()
    assert.equal(packed.type, "module")
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      assert.deepEqual(packed[field] ?? {}, {}, `unexpected ${field}`)
    }

    const words = await import(pathToFileURL(join(pkg, "words.js")).href)
    const { complete } = words.createWords()
    assert.equal(complete("комми"), "т")
    assert.equal(complete("The sheet was crumpl"), "ed")
    assert.equal(complete("Это было преднамер"), "енно")

    // Load the real ESM graph; stub only imports supplied by the OpenCode host.
    Bun.plugin({
      name: "opencode-host-smoke",
      setup(build) {
        build.module("@opencode/plugin/tui", () => ({
          loader: "object", exports: { Plugin: { define: (plugin) => plugin } },
        }))
        build.module("@opentui/core", () => ({
          loader: "object", exports: { BoxRenderable: class {}, TextRenderable: class {} },
        }))
        build.module("solid-js", () => ({
          loader: "object", exports: { createEffect() {}, createRoot() {}, on() {}, onCleanup() {} },
        }))
      },
    })
    const entry = Bun.resolveSync(`${manifest.name}/tui`, pkg)
    assert.equal(entry, join(pkg, "tui.js"))
    const { default: plugin } = await import(pathToFileURL(entry).href)
    assert.equal(plugin.id, "predict")
    assert.equal(typeof plugin.setup, "function")
    console.log(`Package smoke passed: ${files.size} files, archive/corpus checksums, RU/EN completions and TUI ESM export`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const mode = process.argv[2]
if (mode === "build") await build()
else if (mode === "check") await check()
else throw new Error("Expected build or check")
