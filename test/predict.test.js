import { expect, spyOn, test } from "bun:test"
import { EventEmitter } from "node:events"
import { drawWordOverlay, setupPredict } from "../predict.js"

const user = (id, text) => ({ id, type: "user", text })
const assistant = (text) => ({ type: "assistant", content: [{ type: "text", text }] })
const tick = () => new Promise((resolve) => setImmediate(resolve))

function harness(options, client) {
  const events = new Map(), frames = new Set(), layers = [], toasts = [], learned = []
  const messages = new Map(), pending = new Map(), permissions = new Map(), forms = new Map(), statuses = new Map()
  let route = { type: "session", sessionID: "a" }, mode = "base", marker, watch, slotProps
  let wordOverlay
  const editor = Object.assign(new EventEmitter(), {
    plainText: "", placeholder: "Ask anything", focused: true, isDestroyed: false, visible: true,
    cursorOffset: 0, width: 60, height: 2, visualCursor: { visualCol: 0, visualRow: 0 },
    getClipboardText() {},
    getTextRange(start, end) { return this.plainText.slice(start, end) },
    extmarks: { getAll: () => [] },
    traits: {}, hasSelection: () => false,
    getChildren: () => [],
    insertText(text) { edit(this.plainText + text) },
    submit() { throw Error("must never submit") },
  })
  const parent = { parent: { parent: null }, getChildren: () => [editor, marker].filter(Boolean) }
  editor.parent = parent
  const renderer = {
    currentFocusedEditor: editor, hasSelection: false, requestRender() {},
    setFrameCallback: (frame) => frames.add(frame),
    removeFrameCallback: (frame) => frames.delete(frame),
  }
  const session = {
    get: (sessionID) => ({ id: sessionID, ...(sessionID === "child" ? { parentID: "a" } : {}) }),
    root: (sessionID) => sessionID === "child" ? "a" : sessionID,
    family: (sessionID) => sessionID === "a" ? ["a", "child"] : [sessionID],
    status: (sessionID) => statuses.get(sessionID) ?? "idle",
    pending: { list: (sessionID) => pending.get(sessionID) ?? [] },
    permission: { list: (sessionID) => permissions.get(sessionID) ?? [] },
    form: { list: (sessionID) => forms.get(sessionID) ?? [] },
    message: {
      list: (sessionID) => messages.get(sessionID) ?? [],
      get: (sessionID, id) => messages.get(sessionID)?.find((item) => item.id === id),
    },
  }
  const context = {
    options, client, renderer, theme: { text: { muted: "dim" } },
    data: {
      session,
      on(type, listener) { events.set(type, listener); return () => events.delete(type) },
    },
    keymap: { mode: { current: () => mode }, layer: (layer) => layers.push(layer) },
    ui: {
      router: { current: () => route },
      slot(slot) {
        expect(slot.append).toBe("prompt.footer")
        slotProps = { get sessionID() { return route.sessionID }, mode: "normal" }
        marker = slot.render(slotProps)
        return () => { marker = undefined }
      },
      toast: { show: (toast) => toasts.push(toast) },
    },
  }
  const stop = setupPredict(context, {
    makeWords() {
      const observed = new Set()
      return {
        learn(text) { learned.push(text); observed.add(text) },
        complete(text) {
          if (text.endsWith("hel")) return "lo"
          if (text.endsWith("сверх") && observed.has("сверхпроводимость работает")) return "проводимость"
          return ""
        },
      }
    },
    marker(add) {
      const node = { parent, getChildren: () => [], isDestroyed: false }
      add(node)
      return node
    },
    drawWord(node, { text }) {
      expect(node).toBe(editor)
      wordOverlay = text
      return {
        visible: () => wordOverlay === text,
        remove: () => { wordOverlay = undefined },
      }
    },
    watchRoute(effect) { watch = effect; return () => { watch = undefined } },
  })
  function edit(text) {
    editor.plainText = text
    editor.cursorOffset = text.length
    editor.visualCursor.visualCol = text.length
    editor.emit("line-info-change")
  }
  const event = (type, sessionID, fields = {}, id = type) => events.get(type)?.({ id, data: { sessionID, ...fields } })
  function admitted(sessionID, text, id, delivery = "steer", fields = {}) {
    const message = { ...user(id, text), ...fields }
    messages.set(sessionID, [message])
    pending.set(sessionID, [{ id, delivery }])
    event("session.inbox.enqueued", sessionID, { inboxID: id, item: { type: "user", delivery, payload: message } })
  }
  function changeDelivery(sessionID, inboxID, delivery) {
    pending.set(sessionID, [{ id: inboxID, delivery }])
    event("session.inbox.delivery.changed", sessionID, { inboxID, delivery })
  }
  function delivered(sessionID, id, fields) {
    if (fields) messages.set(sessionID, messages.get(sessionID).map((message) => message.id === id ? { ...message, ...fields } : message))
    pending.delete(sessionID)
    event("session.inbox.delivered", sessionID, { inboxID: id })
  }
  function succeeded(sessionID, reply, id) {
    messages.set(sessionID, [...messages.get(sessionID), assistant(reply), { type: "idle", outcome: "succeeded" }])
    statuses.delete(sessionID)
    event("session.execution.succeeded", sessionID, {}, id)
  }
  const command = (id) => layers.flatMap((layer) => layer().commands).find((cmd) => cmd.id === id)
  return {
    editor, renderer, events, frames, pending, permissions, forms, statuses, edit, event, learned, admitted, changeDelivery, delivered, succeeded, toasts, stop,
    sayStats: () => command("predict.stats").run(),
    tab: () => {
      const cmd = command("predict.accept")
      return cmd?.enabled() ? cmd.run() !== false : false
    },
    frame: () => frames.forEach((frame) => frame()),
    wordOverlay: () => wordOverlay,
    mode: (value) => { mode = value },
    shell: (value) => { slotProps.mode = value ? "shell" : "normal" },
    route: (value) => { route = value; watch?.() },
  }
}

test("word overlay is a sibling of the measured editor and follows its parent-relative cursor", () => {
  let mounted
  const parent = { x: 24, y: 20, add(node) { mounted = node; node.parent = this; return 0 } }
  const editor = { parent, x: 26, y: 21, add() { throw Error("measured editors are leaf nodes") } }
  const ghost = drawWordOverlay(editor, { text: "т", col: 5, row: 0, width: 65 }, (options) => ({
    options, visible: true, isDestroyed: false, destroy() { this.isDestroyed = true },
  }))
  expect(mounted.options).toEqual({ left: 7, top: 1, width: 1, content: "т" })
  expect(ghost.visible()).toBe(true)
  editor.x++
  expect(ghost.visible()).toBe(false)
  editor.x--
  editor.parent = { ...parent }
  expect(ghost.visible()).toBe(false)
  ghost.remove()
  expect(mounted.isDestroyed).toBe(true)
})

test("word ghost never touches the draft before Tab and only accepts a visible, unchanged tail", () => {
  const h = harness()
  h.route({ type: "home" })
  h.edit("say hel")
  expect(h.tab()).toBe(false)
  h.frame()
  expect(h.wordOverlay()).toBe("lo")
  expect(h.editor.plainText).toBe("say hel")
  h.editor.cursorOffset = 2
  expect(h.tab()).toBe(false)
  h.editor.cursorOffset = 7
  const width = h.editor.width
  h.editor.width = 7
  expect(h.tab()).toBe(false)
  h.frame()
  expect(h.wordOverlay()).toBeUndefined()
  h.editor.width = width
  h.frame()
  expect(h.tab()).toBe(true)
  expect(h.editor.plainText).toBe("say hello")
  expect(h.wordOverlay()).toBeUndefined()
  expect(h.learned).toEqual([])
  h.stop()
  expect(h.events.size).toBe(0)
  expect(h.frames.size).toBe(0)
})

test("host owns Tab for dialogs, autocomplete, shell, queued work, permission/form, subagents and selections", () => {
  const h = harness()
  h.edit("hel")
  const block = [
    () => { h.mode("autocomplete"); return () => h.mode("base") },
    () => { h.mode("dialog"); return () => h.mode("base") },
    () => { h.shell(true); return () => h.shell(false) },
    () => { h.pending.set("a", [{ id: "queued", delivery: "queue" }]); return () => h.pending.clear() },
    () => { h.permissions.set("child", [{ id: "ask" }]); return () => h.permissions.clear() },
    () => { h.forms.set("a", [{ id: "answer" }]); return () => h.forms.clear() },
    () => { h.statuses.set("a", "running"); return () => h.statuses.clear() },
    () => { h.renderer.hasSelection = true; return () => { h.renderer.hasSelection = false } },
    () => { h.renderer.currentFocusedEditor = {}; return () => { h.renderer.currentFocusedEditor = h.editor } },
    () => { h.route({ type: "session", sessionID: "child" }); return () => h.route({ type: "session", sessionID: "a" }) },
  ]
  for (const guard of block) {
    h.frame()
    expect(h.wordOverlay()).toBe("lo")
    const reset = guard()
    expect(h.tab()).toBe(false)
    h.frame()
    expect(h.wordOverlay()).toBeUndefined()
    reset()
  }
  expect(h.editor.plainText).toBe("hel")
  h.stop()
})

test("insertion failure consumes Tab and warns once without exposing the error or changing the draft", () => {
  const h = harness()
  h.editor.insertText = () => { throw Error("private editor data: person@example.test") }
  for (const draft of ["hel", "say hel"]) {
    h.edit(draft)
    h.frame()
    expect(h.wordOverlay()).toBe("lo")
    expect(h.tab()).toBe(true)
    expect(h.wordOverlay()).toBeUndefined()
    expect(h.editor.plainText).toBe(draft)
  }
  expect(h.toasts).toHaveLength(1)
  expect(h.toasts[0].message).toMatch(/could not insert/i)
  expect(h.toasts[0].message).not.toContain("person@example.test")
  h.sayStats()
  expect(h.toasts.at(-1).message).toContain("words accepted: 0")
  h.stop()
})

test("only delivered ordinary submitted prose is learned; words remain private to their own session", () => {
  const h = harness()
  h.edit("сверхпроводимость работает")
  h.frame()
  expect(h.learned).toEqual([])
  h.admitted("a", "сверхпроводимость работает", "one")
  expect(h.learned).toEqual([])
  h.delivered("a", "one")
  h.delivered("a", "one")
  h.admitted("a", "queued secret", "two", "queue")
  h.delivered("a", "two")
  h.admitted("a", "cancelled secret", "three")
  h.event("session.inbox.cancelled", "a", { inboxID: "three" })
  h.delivered("a", "three")
  h.admitted("a", "synthetic secret", "four", "steer", { metadata: { automation: true } })
  h.delivered("a", "four")
  h.admitted("a", "/command argument", "five")
  h.delivered("a", "five")
  h.admitted("child", "subagent secret", "six")
  h.delivered("child", "six")
  expect(h.learned).toEqual(["сверхпроводимость работает"])
  h.edit("сверх")
  h.frame()
  expect(h.wordOverlay()).toBe("проводимость")
  h.route({ type: "session", sessionID: "b" })
  h.frame()
  expect(h.wordOverlay()).toBeUndefined()
  h.stop()
})

test("one successful turn produces an editable offline follow-up; it restores the native placeholder", async () => {
  const h = harness()
  h.admitted("a", "Check my change", "sent")
  h.event("session.execution.started", "a")
  h.delivered("a", "sent")
  h.delivered("a", "sent")
  h.succeeded("a", "I fixed the input parser.", "success")
  h.event("session.execution.succeeded", "a", {}, "success")
  await tick()
  h.frame()
  expect(h.editor.placeholder).toMatch(/which tests to run/)
  expect(h.editor.plainText).toBe("")
  h.editor.placeholder = "Host updated"
  expect(h.tab()).toBe(false)
  h.frame()
  expect(h.editor.placeholder).toMatch(/which tests to run/)
  expect(h.tab()).toBe(true)
  expect(h.editor.plainText).toMatch(/which tests to run/)
  expect(h.editor.placeholder).toBe("Host updated")
  h.edit("")
  h.event("session.execution.succeeded", "a", {}, "success")
  await tick()
  h.frame()
  expect(h.tab()).toBe(false)
  h.sayStats()
  expect(h.toasts.at(-1).message).toContain("follow-ups accepted: 1")
  expect(h.toasts.at(-1).message).not.toContain("Check my change")
  h.stop()
})

test("delivery-mode changes only admit observed eligible prose that is actually steered", () => {
  const h = harness()
  h.admitted("a", "Promoted prose", "promoted", "queue")
  h.changeDelivery("a", "promoted", "steer")
  expect(h.learned).toEqual([])
  h.delivered("a", "promoted")
  h.admitted("a", "Demoted prose", "demoted")
  h.changeDelivery("a", "demoted", "queue")
  h.delivered("a", "demoted")
  h.admitted("a", "Promoted again", "both")
  h.changeDelivery("a", "both", "queue")
  h.changeDelivery("a", "both", "steer")
  h.delivered("a", "both")
  h.admitted("a", "Automated text", "automated", "queue", { metadata: { automation: true } })
  h.changeDelivery("a", "automated", "steer")
  h.delivered("a", "automated", { metadata: {} })
  h.admitted("a", "Initially plain", "changed", "queue")
  h.changeDelivery("a", "changed", "steer")
  h.delivered("a", "changed", { files: [{ uri: "file:///test" }] })
  h.route({ type: "session", sessionID: "b" })
  h.admitted("a", "Unseen plain prose", "unseen", "queue")
  h.route({ type: "session", sessionID: "a" })
  h.changeDelivery("a", "unseen", "steer")
  h.delivered("a", "unseen")
  expect(h.learned).toEqual(["Promoted prose", "Promoted again"])
  h.stop()
})

test("generation failures and timeouts each warn once without leaking provider details or retrying", async () => {
  const timeouts = []
  const clock = spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const timeout = new AbortController()
    timeouts.push(timeout)
    return timeout.signal
  })
  let calls = 0
  const client = { experimental: { generate: { text() {
    if (++calls <= 2) throw Error("private provider error: person@example.test")
    return new Promise(() => {}) // A provider that does not honor cancellation.
  } } } }
  const h = harness({ mode: "hybrid", providerID: "p", modelID: "m" }, client)
  try {
    for (let i = 0; i < 4; i++) {
      h.admitted("a", "Explain the parser", `sent-${i}`)
      h.delivered("a", `sent-${i}`)
      h.succeeded("a", "The parser reads arguments from left to right.", `success-${i}`)
      await tick()
      if (i >= 2) {
        timeouts.at(-1).abort(new DOMException("private timeout: person@example.test", "TimeoutError"))
        await tick()
      }
      h.frame()
      expect(h.tab()).toBe(false)
    }
    expect(calls).toBe(4)
    expect(h.editor.listenerCount("line-info-change")).toBe(0)
    expect(h.toasts).toHaveLength(2)
    expect(h.toasts[0].message).toMatch(/could not generate/i)
    expect(h.toasts[1].message).toMatch(/timed out/i)
    expect(JSON.stringify(h.toasts)).not.toContain("person@example.test")
  } finally {
    h.stop()
    clock.mockRestore()
  }
})

test("invalid hybrid settings warn once while word suggestions remain available", async () => {
  let calls = 0
  const client = { experimental: { generate: { text() { calls++ } } } }
  const h = harness({ mode: "hybrid", providerID: "bad ID: person@example.test" }, client)
  for (const suffix of ["one", "two"]) {
    h.admitted("a", "Explain the parser", suffix)
    h.delivered("a", suffix)
    h.succeeded("a", "The parser reads arguments from left to right.", suffix)
    await tick()
  }
  expect(calls).toBe(0)
  expect(h.toasts).toHaveLength(1)
  expect(h.toasts[0].message).toMatch(/hybrid.*providerID.*modelID/i)
  expect(h.toasts[0].message).not.toContain("person@example.test")
  h.edit("hel")
  h.frame()
  expect(h.tab()).toBe(true)
  expect(h.editor.plainText).toBe("hello")
  h.stop()
})

test("hybrid aborts stale work and doesn't replay a turn after drafts, route changes or permission", async () => {
  const calls = []
  const client = { experimental: { generate: { text(input, req) {
    const promise = Promise.withResolvers()
    calls.push({ ...req, resolve: promise.resolve, reject: promise.reject })
    return promise.promise
  } } } }
  const h = harness({ mode: "hybrid", providerID: "p", modelID: "m" }, client)
  async function start(id) {
    h.admitted("a", "Inspect this change", id)
    h.delivered("a", id)
    h.succeeded("a", "The parser reads arguments from left to right.", id)
    await tick()
    expect(calls.at(-1).signal.aborted).toBe(false)
  }
  for (const cancel of [
    () => { h.edit("my untouched draft"); h.edit("") },
    () => { h.route({ type: "session", sessionID: "b" }); h.route({ type: "session", sessionID: "a" }) },
    () => { h.permissions.set("a", [{ id: "ask" }]); h.frame(); h.permissions.clear() },
    () => h.event("session.execution.started", "a"),
  ]) {
    await start(`sent-${calls.length}`)
    const request = calls.at(-1)
    cancel()
    expect(request.signal.aborted).toBe(true)
    if (calls.length === 1) request.reject(Error("cancelled request"))
    else request.resolve({ text: "Stale predicted text." })
    await tick()
    h.frame()
    expect(h.editor.placeholder).toBe("Ask anything")
    expect(h.tab()).toBe(false)
  }
  expect(calls).toHaveLength(4)
  h.admitted("a", "A different failed turn", "failed")
  h.delivered("a", "failed")
  h.event("session.execution.failed", "a")
  await tick()
  h.frame()
  expect(calls).toHaveLength(4)
  h.edit("Do not overwrite this draft")
  h.admitted("a", "Another submitted turn", "draft-busy")
  h.delivered("a", "draft-busy")
  h.succeeded("a", "The parser reads arguments from left to right.", "draft-busy")
  await tick()
  h.frame()
  expect(calls).toHaveLength(4)
  expect(h.editor.plainText).toBe("Do not overwrite this draft")
  expect(h.toasts).toEqual([])
  h.stop()
})
