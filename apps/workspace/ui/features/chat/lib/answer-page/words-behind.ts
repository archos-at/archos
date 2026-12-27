const MOST_QUOTED = 300
const LEAST_QUOTED = 20
const NUMBER_WEIGHT = 3
const STEM = 6

const WORD = /(\d+(?:[.,]\d+)*)|(\p{L}{4,})/gu
const SENTENCE_END = /(?<=[.!?;:])\s+(?=[\p{Lu}(„"–•-])/u
const HEADING = /^\s{0,3}#{1,6}\s/
const ROW = /^\s*\|/
const RULE = /^[\s|:+-]*$/
const TORN_WORD = /(?<=\p{L})-\n(?=\p{Ll})/gu
const DECORATION = /\*\*|__|^\s*>\s?|^\s*[*•-]\s+/gm
const CHANGE_MARKS = /\[[+~]|[+~]\]/g
const NOT_PRINTED = /<\/?[a-z][^>]*>|⟦/i

function weightsOf(text: string): Map<string, number> {
  const weights = new Map<string, number>()
  for (const [, number, word = ''] of text.matchAll(WORD)) {
    if (number) weights.set(number.replaceAll(',', '.'), NUMBER_WEIGHT)
    else weights.set(word.toLowerCase().slice(0, STEM), 1)
  }
  return weights
}

const printed = (text: string): string => (NOT_PRINTED.test(text) ? '' : text.replace(DECORATION, '').replace(/\s+/g, ' ').trim())

function blocksOf(passage: string): string[] {
  const blocks: string[] = []
  let prose: string[] = []
  for (const line of [...passage.replace(CHANGE_MARKS, '').replace(TORN_WORD, '').split('\n'), '']) {
    const isRow = ROW.test(line)
    if (line.trim() && !isRow && !HEADING.test(line)) {
      prose.push(line)
      continue
    }
    if (prose.length > 0) blocks.push(printed(prose.join('\n')))
    prose = []
    if (isRow && !RULE.test(line)) blocks.push(printed(line).replace(/^[| ]+|[| ]+$/g, ''))
  }
  return blocks
}

function sentencesOf(block: string): string[] {
  const sentences: string[] = []
  for (const sentence of block.split(SENTENCE_END)) {
    const last = sentences.at(-1)
    if (last !== undefined && last.length < LEAST_QUOTED) sentences[sentences.length - 1] = `${last} ${sentence}`
    else sentences.push(sentence)
  }
  return sentences
}

function pieces(sentence: string): string[] {
  if (sentence.length <= MOST_QUOTED) return sentence.length > 3 ? [sentence] : []
  const space = sentence.lastIndexOf(' ', MOST_QUOTED)
  const cut = space > MOST_QUOTED / 2 ? space : MOST_QUOTED
  return [sentence.slice(0, cut).trimEnd(), ...pieces(sentence.slice(cut).trimStart())]
}

/** The passage's own words that a claim rests on: the sentence or table row that shares most of its figures and words. */
export function wordsBehind(claim: string, passage: string): string | null {
  const parts = blocksOf(passage).flatMap(sentencesOf).flatMap(pieces)
  const asked = weightsOf(claim)
  let best = { shared: 0, part: '' }
  for (const part of parts) {
    const shared = [...weightsOf(part)].reduce((sum, [word, weight]) => (asked.has(word) ? sum + weight : sum), 0)
    if (shared > best.shared) best = { shared, part }
  }
  if (best.shared > 0) return best.part
  return parts.length === 1 && parts[0] !== undefined && parts[0].length <= MOST_QUOTED ? parts[0] : null
}
