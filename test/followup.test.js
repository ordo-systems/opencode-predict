import { expect, test } from "bun:test"
import { followup } from "../followup.js"

const user = (id, text, fields) => ({ id, type: "user", text, ...fields })
const assistant = (text) => ({ type: "assistant", content: [{ type: "text", text }] })
const turn = (text, reply) => [user("sent", text), assistant(reply), { type: "idle", outcome: "succeeded" }]
const signal = () => new AbortController().signal

test("offline follow-ups use local templates in the user's language without a client", async () => {
  const engine = followup()
  expect(engine.mode).toBe("offline")
  expect(await engine.suggest(turn("Добавь проверку", "Добавил проверку аргументов."), "sent", signal())).toMatch(/проверить изменения/)
  expect(await engine.suggest(turn("Add a check", "I added the argument check."), "sent", signal())).toMatch(/verify the changes/)
  expect(await engine.suggest(turn("Add a check", "I added the argument check."), "other", signal())).toBe("")
})

test("offline stays silent without evidence of a familiar scenario", async () => {
  const engine = followup()
  for (const [prompt, reply] of [
    ["Explain SQLite", "SQLite is an embedded database."],
    ["Can you clarify this?", "Which database did you mean?"],
    ["Compare the proposed plans", "The plan leaves several questions open."],
    ["Confirm the change", "Fixed the parser?"],
    ["Revise the plan", "I updated the plan and left implementation open."],
    ["Объясни диагностику", "Если тесты не прошли, отчёт содержит ошибки."],
    ["Explain the setup", "The plan predicts an error if tests fail."],
  ]) {
    expect(await engine.suggest(turn(prompt, reply), "sent", signal())).toBe("")
  }
})

test("hybrid resolves familiar scenarios locally without a provider call", async () => {
  let calls = 0
  const client = { experimental: { generate: { text() { calls++; return { text: "Provider response." } } } } }
  const engine = followup({ mode: "hybrid", providerID: "p", modelID: "m" }, client)
  for (const [prompt, reply, expected] of [
    ["Fix validation", "I fixed the input parser.", /verify the changes/],
    ["Check the parser", "I fixed the input parser. The tests failed.", /which tests failed/],
    ["Проверь парсер", "Тесты не прошли.", /какие тесты не прошли/],
    ["Check the parser", "I fixed the input parser. Tests were not run.", /which focused tests/i],
    ["Check the parser", "No tests were run.", /which focused tests/i],
    ["Исправь ввод", "Исправил обработчик. Тесты не запускал.", /какие тесты запустить/],
  ]) {
    expect(await engine.suggest(turn(prompt, reply), "sent", signal())).toMatch(expected)
  }
  expect(calls).toBe(0)
})

test("hybrid sends only a tiny successful plain pair via the explicit experimental model", async () => {
  const calls = []
  const client = {
    experimental: { generate: { text(input, req) {
      calls.push({ input, req })
      return { text: "Show me the focused checks." }
    } } },
    generate: { text() { throw Error("legacy alias") } },
  }
  const engine = followup({ mode: "hybrid", providerID: "test-provider", modelID: "org/test-model" }, client)
  const abort = signal()
  const messages = [
    user("old", "OLDER_PRIVATE_TEXT"),
    user("sent", "Check the change"),
    { type: "synthetic", text: "EDITOR_CONTEXT" },
    { type: "assistant", content: [{ type: "tool", input: "TOOL_SECRET" }] },
    { type: "assistant", content: [
      { type: "reasoning", text: "HIDDEN_REASONING" },
      { type: "text", text: `PLAIN_REPLY ${"abcdefgh ".repeat(100)}END_MARKER` },
    ] },
    { type: "idle", outcome: "succeeded" },
  ]
  expect(await engine.suggest(messages, "sent", abort)).toBe("Show me the focused checks.")
  expect(calls).toHaveLength(1)
  const { input, req } = calls[0]
  expect(input.model).toEqual({ providerID: "test-provider", id: "org/test-model" })
  expect(req.signal).toBe(abort)
  expect(input.prompt).toContain("Check the change")
  expect(input.prompt).toContain("PLAIN_REPLY")
  expect(input.prompt).not.toMatch(/OLDER_PRIVATE_TEXT|EDITOR_CONTEXT|TOOL_SECRET|HIDDEN_REASONING|END_MARKER/)
  expect(input.prompt.length).toBeLessThan(1200)
  expect(await engine.suggest([...messages, user("unsent", "QUEUED_DRAFT")], "sent", abort)).toBe("")
  expect(calls).toHaveLength(1)
})

test("unsafe modes and content are rejected; provider errors are neither retried nor turned into templates", async () => {
  let calls = 0
  const client = { experimental: { generate: { text() { calls++; throw Error("offline fixture") } } } }
  const messages = turn("Explain index types", "A B-tree keeps its search keys ordered.")
  for (const options of [
    { mode: "hybrid", providerID: "p" },
    { mode: "hybrid", model: "session", providerID: "p", modelID: "m" },
    { mode: "hybrid", model: "session", modelID: "m" },
    { mode: "hybrid", model: "auto", providerID: "p", modelID: "m" },
    { mode: "local-llm", providerID: "localhost", modelID: "m" },
    { mode: "typo" },
  ]) {
    const disabled = followup(options, client)
    expect(await disabled.suggest(messages, "sent", signal())).toBe("")
    expect(await disabled.suggest(turn("Fix validation", "I fixed the input parser."), "sent", signal())).toBe("")
  }
  expect(calls).toBe(0)
  const engine = followup({ mode: "hybrid", providerID: "p", modelID: "m" }, client)
  expect(await engine.suggest(turn("/shell command", "A B-tree keeps its search keys ordered."), "sent", signal())).toBe("")
  const attached = [user("sent", "Read files", { files: [{ uri: "file:///test" }] }), ...messages.slice(1)]
  expect(await engine.suggest(attached, "sent", signal())).toBe("")
  expect(await engine.suggest(turn("Check", "Done"), "sent", AbortSignal.abort())).toBe("")
  expect(calls).toBe(0)
  await expect(engine.suggest(messages, "sent", signal())).rejects.toThrow("offline fixture")
  expect(calls).toBe(1)
})

test("hybrid doesn't turn unsafe output or an exact echo into an editable prompt", async () => {
  let response, calls = 0
  const client = { experimental: { generate: { text() { calls++; return { text: response } } } } }
  const engine = followup({ mode: "hybrid", providerID: "p", modelID: "m" }, client)
  const unsafe = ["NONE", "Explain index types", "/exit", "!rm file", "Okay\nNext line", "hi\tthere", "hi\u001b[0m", "quit", "<tool>don't</tool>"]
  for (response of unsafe) {
    expect(await engine.suggest(turn("Explain index types", "A B-tree keeps its search keys ordered."), "sent", signal())).toBe("")
  }
  expect(calls).toBe(unsafe.length)
})
