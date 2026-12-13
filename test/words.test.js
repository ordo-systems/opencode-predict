import { expect, test } from "bun:test"
import { createWords } from "../words.js"

test("completes Russian forms and developer terms in either language of a mixed draft", () => {
  const { complete } = createWords()
  expect(complete("комми")).toBe("т")
  expect(complete("запус")).toBe("ти")
  expect(complete("Please make a КОММИ")).toBe("Т")
  expect(complete("Обнови dependenc")).toBe("y")
})

test.each([
  ["плаги", "н"],
  ["конфи", "г"],
  ["ревь", "ю"],
  ["сборк", "у"],
  ["запусти пайп", "лайн"],
  ["запусти pipel", "ine"],
])("completes the developer term in %s", (draft, suffix) => {
  expect(createWords().complete(draft)).toBe(suffix)
})

test("completes from the corpus beyond its first 20,000 words", () => {
  const { complete } = createWords()
  expect(complete("The sheet was crumpl")).toBe("ed")
  expect(complete("Это было преднамер")).toBe("енно")
})

test("adapts to submitted bigrams and trigrams without learning from drafts", () => {
  const words = createWords()
  expect(words.complete("please run ")).toBe("")
  words.complete("please run checks")
  expect(words.complete("please run ")).toBe("")
  words.learn("Please run checks.")
  expect(words.complete("please run ")).toBe("")
  words.learn("Please run checks.")
  words.learn("We run tests.")
  words.learn("We run tests.")
  words.learn("We run tests.")
  expect(words.complete("please run ")).toBe("checks")
  expect(words.complete("run ")).toBe("tests")
  expect(words.complete("please run check")).toBe("s")
  expect(createWords().complete("please run ")).toBe("")
})

test("does not learn sensitive, non-prose, unknown or punctuation-separated transitions", () => {
  const { learn, complete } = createWords()
  for (const prompt of [
    "password: please deploy cinnamon",
    "пароль: please deploy cinnamon",
    "please deploy `cinnamon`",
    "Here is code: ``\nplease deploy cinnamon\n``",
    "```\nplease deploy cinnamon\n```",
    "/command please deploy cinnamon",
    "please deploy https://example.test cinnamon",
    "please deploy some/path cinnamon",
    "please deploy. cinnamon",
    "please deploy qzxhiddenphrase",
  ]) {
    learn(prompt)
    learn(prompt)
    expect(complete("please deploy ")).toBe("")
  }
})

test("returns no suffix for completed words, short prefixes or protected draft ends", () => {
  const { complete } = createWords()
  for (const draft of [
    "", "c", "коммит", "src/комми", "https://host/комми", "run `комми",
    "run ``\nкомми", "```\nкомми", "/help комми", "password: комми",
  ]) {
    expect(complete(draft)).toBe("")
  }
  expect(complete("```\nhello\n```\nСделай комми")).toBe("т")
})

test("evicts old transitions while retaining recently learned ones", () => {
  const { learn, complete } = createWords()
  learn("please deploy cinnamon")
  learn("please deploy cinnamon")
  expect(complete("please deploy ")).toBe("cinnamon")

  const common = `apple arrow basket bear boat book box bridge brother cake camera car chair clock
    coat coffee cup desk dinner dog door dress drum earth engine family field fire flower food
    fork garden glass grass green ground hand head horse house light lion moon mouse night paper
    piano picture plant rain road rock room sheep snow spoon star stone table train tree`.trim().split(/\s+/)
  for (const first of common) {
    for (const second of common) learn(`${first} ${second} thing`)
  }
  learn("open browser window")
  learn("open browser window")
  expect(complete("please deploy ")).toBe("")
  expect(complete("open browser ")).toBe("window")
})
