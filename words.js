import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"

const EN = /^[a-z]+(?:['-][a-z]+)*$/i
const RU = /^[а-яё]+(?:-[а-яё]+)*$/iu
const SENSITIVE = /(?:^|[^\p{L}])(?:passwords?|passwd|passphrases?|credentials?|secrets?|tokens?|bearer|authorization|cookies?|(?:api|access|private|ssh)[ _-]?keys?|парол[а-яё]*|секрет[а-яё]*|токен[а-яё]*)(?!\p{L})/iu
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const CODE = /^(?:[ \t]*[!/$>]| {4}|\t|[ \t]*(?:(?:const|let|var)\s+\S+\s*[:=]|function\s*\w*\s*\())/
const OPEN = /^[("'“«[{]+/u
const CLOSE = /[.,!?;:)"'”»\]}]+$/u
const normalize = (word) => word.replaceAll("’", "'").toLowerCase()
const asset = (file) => readFileSync(new URL(`./data/${file}`, import.meta.url))
const MAX_INPUT = 16_000
const MAX_CONTEXTS = 2_048
const MAX_CHOICES = 8

let lexicons

function loadLexicons() {
  const [en, ru] = asset("jargon.txt").toString("utf8").trim().split("\n")
  return [["en", EN, en], ["ru", RU, ru]].map(([language, script, jargon]) => {
    const preferred = jargon.split(/\s+/u)
    const words = new Set(preferred)
    const bins = new Map()
    // The pinned rows are already ordered by frequency within this language.
    for (const row of gunzipSync(asset(`${language}.txt.gz`)).toString("utf8").split("\n")) {
      const word = row.slice(0, row.indexOf(" "))
      if (!script.test(word) || word.length > 40) continue
      words.add(word)
      const key = word.slice(0, 2)
      if (!bins.has(key)) bins.set(key, [])
      bins.get(key).push(word)
    }
    return { script, words, preferred, bins }
  })
}

// Prose masking and contextual backoff inspired by OpenCode Quill (see data/README.md).
function* proseLines(text) {
  let fence = "", inline = 0
  for (const line of text.split("\n")) {
    const mark = FENCE.exec(line)?.[1]
    if (fence) {
      if (mark?.[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = ""
      yield ""
    } else if (mark && !inline) {
      fence = mark
      yield ""
    } else if (inline || line.includes("`")) {
      const visible = line.replace(/`+|[^`]+/gu, (part) => {
        if (part[0] !== "`") return inline ? "\0" : part
        inline = inline === part.length ? 0 : inline || part.length
        return "\0"
      })
      yield CODE.test(line) ? "" : visible
    } else {
      yield CODE.test(line) ? "" : line
    }
  }
}

function remember(map, key, value, limit) {
  map.delete(key)
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value)
}

export function createWords() {
  const dictionaries = lexicons ??= loadLexicons()
  const known = (word) => dictionaries.some(({ words }) => words.has(word))
  const transitions = new Map()

  function learn(text) {
    if (text.length > MAX_INPUT || SENSITIVE.test(text)) return
    for (const line of proseLines(text)) {
      let previous = "", older = ""
      for (const token of line.match(/\S+/gu) ?? []) {
        const inner = token.replace(OPEN, "")
        const word = normalize(inner.replace(CLOSE, ""))
        if (inner !== token) previous = older = ""
        if (known(word)) {
          for (const context of older ? [previous, `${older} ${previous}`] : previous ? [previous] : []) {
            const choices = transitions.get(context) ?? new Map()
            remember(choices, word, Math.min(255, (choices.get(word) ?? 0) + 1), MAX_CHOICES)
            remember(transitions, context, choices, MAX_CONTEXTS)
          }
          older = previous
          previous = word
        } else {
          previous = older = ""
        }
        if (CLOSE.test(inner)) previous = older = ""
      }
    }
  }

  function complete(text) {
    if (!text || text.length > MAX_INPUT) return ""
    let line = ""
    for (const prose of proseLines(text)) line = prose
    if (!line || SENSITIVE.test(line)) return ""

    const tokens = line.match(/\S+/gu) ?? []
    const next = /[ \t]$/.test(line)
    const typed = next ? "" : (tokens.pop() ?? "").replace(OPEN, "")
    const prefix = normalize(typed)
    const dictionary = next ? null : dictionaries.find(({ script }) => script.test(prefix))
    if (!next && (!dictionary || prefix.length < 2 || prefix.length > 40)) return ""

    const [previous, older] = tokens.slice(-2).reverse().map(normalize)
    let word = ""
    if (previous) {
      for (const context of older ? [`${older} ${previous}`, previous] : [previous]) {
        let best = 1
        for (const [candidate, count] of transitions.get(context) ?? []) {
          if (!candidate.startsWith(prefix) || count < 2) continue
          if (count > best) {
            best = count
            word = candidate
          } else if (count === best) word = ""
        }
        if (word) break
      }
    }
    if (next) return word
    if (!word) {
      if (dictionary.words.has(prefix)) return ""
      if (prefix.length >= 4) word = dictionary.preferred.find((entry) => entry.startsWith(prefix))
      word ||= dictionary.bins.get(prefix.slice(0, 2))?.find((entry) => entry.startsWith(prefix)) ?? ""
    }
    const suffix = word.slice(prefix.length)
    return typed === typed.toUpperCase() ? suffix.toUpperCase() : suffix
  }

  return { learn, complete }
}
