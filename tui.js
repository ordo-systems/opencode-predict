import { Plugin } from "@opencode/plugin/tui"
import { BoxRenderable, TextRenderable } from "@opentui/core"
import { createEffect, createRoot, on, onCleanup } from "solid-js"
import { createWords } from "./words.js"
import { drawWordOverlay, setupPredict } from "./predict.js"

function watch(read, change, defer = false) {
  return createRoot((dispose) => {
    createEffect(on(read, change, { defer }))
    return dispose
  })
}

export default Plugin.define({
  id: "predict",
  setup(context) {
    const renderer = context.renderer
    return setupPredict(context, {
      makeWords: createWords,
      marker(add) {
        const marker = new BoxRenderable(renderer, { width: 0, height: 0 })
        onCleanup(add(marker))
        return marker
      },
      drawWord(editor, word) {
        return drawWordOverlay(editor, word, (options) => new TextRenderable(renderer, {
          ...options, position: "absolute", height: 1, zIndex: 1,
          fg: context.theme.text.muted, wrapMode: "none", selectable: false,
        }))
      },
      watchRoute(reset) {
        return watch(() => {
          const route = context.ui.router.current()
          return route.type === "session" ? `session:${route.sessionID}` : route.type
        }, reset, true)
      },
      watchModel: watch,
    })
  },
})
