import { followup, modelRef, userProse } from "./followup.js"

const HOME = Symbol("home prompt")
const notices = {
  configuration: "Hybrid follow-ups are disabled. Check the model selector or providerID and modelID.",
  generation: "Could not generate a follow-up.",
  timeout: "Follow-up generation timed out.",
  insertion: "Could not insert the suggestion.",
}

// Scope the editor lookup to the prompt containing our footer marker, never the app tree.
function composer(marker) {
  const search = (node) => !node.isDestroyed && node.visible !== false
    ? typeof node.getClipboardText === "function" ? [node] : node.getChildren?.().flatMap(search) ?? []
    : []
  for (let node = marker.parent; node?.parent; node = node.parent) {
    const editors = search(node)
    if (editors.length) return editors.length === 1 ? editors[0] : undefined
  }
}

export function drawWordOverlay(editor, { text, col, row, width }, create) {
  // OpenTUI measures the textarea as a leaf. Overlay its cursor from the containing box.
  const parent = editor.parent
  if (!parent || parent.isDestroyed) return
  const left = col + editor.x - parent.x, top = row + editor.y - parent.y
  const overlay = create({ left, top, width: Math.min(width, text.length), content: text })
  if (parent.add(overlay) < 0) {
    overlay.destroy()
    return
  }
  return {
    visible: () => !overlay.isDestroyed && overlay.visible && overlay.parent === parent && editor.parent === parent
      && col + editor.x - parent.x === left && row + editor.y - parent.y === top,
    remove: () => { if (!overlay.isDestroyed) overlay.destroy() },
  }
}

export function setupPredict(context, { makeWords, marker, drawWord, watchRoute, watchModel }) {
  const { data, renderer, ui, keymap } = context
  const { session } = data
  const engine = followup(context.options, context.client)
  const stats = { learned: 0, words: 0, followups: 0, suggestions: 0, failed: 0, cancelled: 0, sessionUnavailable: 0 }
  const markers = new Set(), models = new Map(), admissions = new Map()
  const deliveries = new Set(), successes = new Set()
  const warned = new Set()
  const base = makeWords()
  let disposed = false, delivered, prediction, shown, memo, epoch = 0

  function warn(kind) {
    if (warned.has(kind)) return
    warned.add(kind)
    ui.toast.show({ title: "OpenCode Predict", message: notices[kind], variant: "warning" })
  }
  if (context.options?.mode === "hybrid" && engine.mode === "disabled") warn("configuration")

  function routeKey() {
    const route = ui.router.current()
    if (route.type === "home") return HOME
    if (route.type === "session" && session.get(route.sessionID) && session.root(route.sessionID) === route.sessionID) {
      return route.sessionID
    }
  }

  function editable(key) {
    if (disposed || !key || routeKey() !== key || keymap.mode.current() !== "base" || renderer.hasSelection) return
    if (key !== HOME && (session.status(key) !== "idle" || session.pending.list(key).length
      || [key, ...session.family(key)].some((id) => session.permission.list(id)?.length || session.form.list(id)?.length))) return
    const focused = renderer.currentFocusedEditor
    if (!focused?.focused || focused.isDestroyed || typeof focused.getClipboardText !== "function"
      || focused.hasSelection() || focused.extmarks.getAll().length
      || focused.traits.capture?.includes("navigate")) return
    for (let node = focused; node; node = node.parent) if (node.visible === false) return
    for (const { props, node } of markers) {
      if (!node.isDestroyed && props.mode === "normal" && (props.sessionID ?? HOME) === key && composer(node) === focused) return focused
    }
  }

  function hide() {
    if (!shown) return
    const { editor, text, original, overlay } = shown
    shown = undefined
    if (overlay) overlay.remove()
    else if (!editor.isDestroyed && editor.placeholder === text) editor.placeholder = original
  }

  function cancel() {
    epoch++
    if (prediction) {
      const { control, editor, edit, text, unwatch } = prediction
      prediction = undefined
      unwatch?.()
      if (!text) stats.cancelled++
      control.abort()
      editor.off("line-info-change", edit)
    }
    if (shown?.kind === "followup") hide()
  }

  function word(key, draft) {
    if (memo?.key === key && memo.draft === draft) return memo.text
    const text = userProse({ text: draft }) ? (models.get(key) ?? base).complete(draft) : ""
    memo = { key, draft, text }
    return text
  }

  const atTail = (editor) => editor.getTextRange(0, editor.cursorOffset) === editor.plainText

  function readModel() {
    try { return modelRef(ui.model?.current?.()) } catch { return undefined }
  }
  const modelKey = () => JSON.stringify(readModel())
  const modelMatches = (current) => !current?.modelKey || current.modelKey === modelKey()

  function draw() {
    const key = routeKey(), editor = editable(key), draft = editor?.plainText
    if (prediction && (prediction.key !== key || prediction.editor !== editor || draft !== "")) cancel()
    if (!editor || !atTail(editor)) {
      memo = undefined
      hide()
      return
    }
    const { visualCol: col, visualRow: row } = editor.visualCursor
    const width = editor.width - col
    const kind = draft ? "word" : "followup"
    const text = draft ? word(key, draft) : prediction?.text
    if (!text || width < 1 || col < 0 || row < 0 || row >= editor.height) {
      hide()
      return
    }
    if (shown?.editor === editor && shown.key === key && shown.draft === draft && shown.text === text
      && shown.col === col && shown.row === row && shown.width === width
      && (shown.overlay ? shown.overlay.visible() : editor.placeholder === text)) return
    hide()
    if (kind === "word") {
      const overlay = drawWord(editor, { text, col, row, width })
      if (overlay) shown = { editor, key, draft, text, kind, col, row, width, overlay }
    } else {
      const original = editor.placeholder
      editor.placeholder = text
      shown = { editor, key, draft, text, kind, col, row, width, original }
    }
  }

  function canAccept() {
    if (!shown) return false
    const { editor, key, draft, overlay, text, col, row, width } = shown
    return editable(key) === editor && editor.plainText === draft && atTail(editor)
      && editor.visualCursor.visualCol === col && editor.visualCursor.visualRow === row && editor.width - col === width
      && (overlay ? overlay.visible() : editor.placeholder === text)
  }

  function remember(set, id) {
    if (typeof id !== "string" || set.has(id)) return false
    set.add(id)
    if (set.size > 64) set.delete(set.values().next().value)
    return true
  }

  async function settled({ id, data: { sessionID } }) {
    if (disposed || engine.mode === "disabled" || routeKey() !== sessionID || !remember(successes, id) || !delivered) return
    const deliveredID = delivered, revision = epoch
    delivered = undefined
    // Let the host's data reducer finish publishing the terminal state.
    await Promise.resolve()
    const editor = editable(sessionID)
    if (revision !== epoch || !editor || editor.plainText !== "") return
    const control = new AbortController()
    const edit = () => { if (editor.plainText !== "") cancel() }
    const current = { key: sessionID, editor, control, edit }
    prediction = current
    editor.on("line-info-change", edit)
    const deadline = AbortSignal.timeout(8_000)
    const signal = AbortSignal.any([control.signal, deadline])
    const stillEditing = () => prediction === current && editable(sessionID) === editor && editor.plainText === ""
    let abort
    try {
      signal.throwIfAborted()
      const interrupted = new Promise((_, reject) => {
        abort = () => reject(signal.reason)
        signal.addEventListener("abort", abort, { once: true })
      })
      const suggestion = engine.suggest(session.message.list(sessionID), deliveredID, signal, {
        selectSessionModel() {
          const model = readModel()
          if (!model) return
          current.modelKey = JSON.stringify(model)
          const unwatch = watchModel(modelKey, (key) => {
            if (prediction === current && key !== current.modelKey) cancel()
          })
          if (prediction === current) current.unwatch = unwatch
          else unwatch()
          return model
        },
        onSessionUnavailable() { stats.sessionUnavailable++ },
      })
      const text = await Promise.race([suggestion, interrupted])
      signal.throwIfAborted()
      if (!stillEditing() || !modelMatches(current)) return
      if (text) {
        current.text = text
        stats.suggestions++
        renderer.requestRender()
      }
    } catch {
      if (!control.signal.aborted && stillEditing() && modelMatches(current)) {
        stats.failed++
        warn(deadline.aborted ? "timeout" : "generation")
      }
    } finally {
      if (abort) signal.removeEventListener("abort", abort)
      if (prediction === current && !current.text) {
        prediction = undefined
        current.unwatch?.()
        editor.off("line-info-change", edit)
      }
    }
  }

  const onCurrent = (type, handle) => data.on(type, (event) => {
    if (!disposed && routeKey() === event.data.sessionID) return handle(event.data)
  })
  const reset = () => {
    delivered = undefined
    admissions.clear()
    memo = undefined
    cancel()
    hide()
  }
  const off = [
    ui.slot({
      append: "prompt.footer",
      render: (props) => marker((node) => {
        const entry = { props, node }
        markers.add(entry)
        return () => {
          markers.delete(entry)
          if (prediction && !editable(prediction.key)) cancel()
          if (shown && !canAccept()) hide()
        }
      }),
    }),
    watchRoute(reset),
    onCurrent("session.inbox.enqueued", ({ inboxID, item }) => {
      cancel()
      if (item.type !== "user" || !userProse(item.payload)) return
      admissions.set(inboxID, item.delivery)
      if (admissions.size > 16) admissions.delete(admissions.keys().next().value)
    }),
    onCurrent("session.inbox.cancelled", ({ inboxID }) => admissions.delete(inboxID)),
    onCurrent("session.inbox.delivery.changed", ({ inboxID, delivery }) => {
      if (admissions.has(inboxID)) admissions.set(inboxID, delivery)
    }),
    onCurrent("session.inbox.delivered", ({ sessionID, inboxID }) => {
      if (!remember(deliveries, inboxID)) return
      delivered = undefined
      const delivery = admissions.get(inboxID)
      admissions.delete(inboxID)
      if (delivery !== "steer") return
      const message = session.message.get(sessionID, inboxID)
      const text = message?.type === "user" && userProse(message)
      if (!text) return
      const model = models.get(sessionID) ?? makeWords()
      models.delete(sessionID)
      models.set(sessionID, model)
      if (models.size > 16) models.delete(models.keys().next().value)
      model.learn(text)
      memo = undefined
      delivered = inboxID
      stats.learned++
    }),
    data.on("session.execution.succeeded", settled),
    onCurrent("session.execution.started", cancel),
    onCurrent("session.execution.failed", reset),
    onCurrent("session.execution.interrupted", reset),
    onCurrent("session.shell.started", reset),
    data.on("server.connected", reset),
    data.on("session.deleted", ({ data: { sessionID } }) => {
      models.delete(sessionID)
      if (ui.router.current().sessionID === sessionID) reset()
    }),
  ]
  renderer.setFrameCallback(draw)
  keymap.layer(() => ({
    mode: "base", priority: 2,
    commands: [{
      id: "predict.accept",
      bind: "tab",
      enabled: canAccept,
      run() {
        if (!canAccept()) return false
        const { editor, kind, text } = shown
        if (kind === "followup" && !modelMatches(prediction)) {
          cancel()
          return
        }
        hide()
        if (kind === "followup") cancel()
        try { editor.insertText(text) } catch {
          warn("insertion")
          return
        }
        stats[kind === "word" ? "words" : "followups"]++
      },
    }],
  }))
  keymap.layer(() => ({
    mode: "global",
    commands: [{
      id: "predict.stats", title: "Predict stats", palette: true, slash: { name: "predict-stats" },
      run() {
        ui.toast.show({
          title: "OpenCode Predict",
          message: `${engine.mode} · learned: ${stats.learned} · words accepted: ${stats.words} · follow-ups accepted: ${stats.followups}`
            + ` · follow-ups made: ${stats.suggestions} · failed: ${stats.failed} · cancelled: ${stats.cancelled}`
            + ` · session unavailable: ${stats.sessionUnavailable}`,
        })
      },
    }],
  }))
  return () => {
    disposed = true
    reset()
    renderer.removeFrameCallback(draw)
    off.forEach((stop) => stop())
    markers.clear()
    models.clear()
    deliveries.clear()
    successes.clear()
  }
}
