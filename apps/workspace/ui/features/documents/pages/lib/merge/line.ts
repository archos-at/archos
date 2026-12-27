import { Fragment, Mark, type Node as PageNode, type NodeType, type Schema } from '@tiptap/pm/model'
import { commonPairs, type Pair } from './align'
import { TOKENS, isWord, type Place } from './places'
import { both, inOrder, settled, type Both } from './sides'

export interface Unit {
  readonly key: string
  readonly marks: readonly (readonly Mark[])[]
  readonly element: PageNode | null
  readonly cut: Place | null
  readonly twin?: Place | null
}

const LINE_BREAK = '\n'
const CUT = '\u0000cut'
const NO_MARKS: readonly Mark[] = []

export const cutBefore = (line: Place): Unit => ({ key: CUT, marks: [], element: null, cut: line })
const isBlank = ({ key, element }: Unit): boolean => element === null && key.trim() === ''
const isSpeaking = ({ key, element, cut }: Unit): boolean => cut !== null || element !== null || key === LINE_BREAK || isWord(key)
const isPlainWord = ({ key, element, cut }: Unit): boolean => cut === null && element === null && isWord(key)
export const sizeOf = ({ key, element }: Unit): number => (element ? element.nodeSize : key.length)

export function unitsOf(line: PageNode): Unit[] {
  const units: Unit[] = []
  let text = ''
  let marks: (readonly Mark[])[] = []
  const endText = (): void => {
    let at = 0
    for (const [key] of text.matchAll(TOKENS)) {
      units.push({ key, marks: marks.slice(at, at + key.length), element: null, cut: null })
      at += key.length
    }
    text = ''
    marks = []
  }
  line.forEach((child) => {
    if (child.isText) {
      text += child.text ?? ''
      marks.push(...Array.from({ length: child.nodeSize }, () => child.marks))
      return
    }
    endText()
    const key = child.type.name === 'hardBreak' ? LINE_BREAK : JSON.stringify([child.type.name, child.attrs])
    units.push({ key, marks: [child.marks], element: child, cut: null })
  })
  endText()
  return units
}

function speakingPairs(pairs: readonly Pair[], before: readonly Unit[], nowCount: number): Pair[] {
  const runs: Pair[][] = []
  for (const pair of pairs) {
    const run = runs[runs.length - 1]
    const last = run?.[run.length - 1]
    if (run && last && last[0] + 1 === pair[0] && last[1] + 1 === pair[1]) run.push(pair)
    else runs.push([pair])
  }
  return runs
    .filter((run) => {
      const [[startA, startB], [endA, endB]] = [run[0] as Pair, run[run.length - 1] as Pair]
      const isReplacedAround = startA > 0 && startB > 0 && endA < before.length - 1 && endB < nowCount - 1
      return !isReplacedAround || run.some(([at]) => isSpeaking(before[at] as Unit))
    })
    .flat()
}

const keysOf = (units: readonly Unit[]): string[] => units.map(({ key }) => key)
export const unitPairs = (before: readonly Unit[], now: readonly Unit[]): Pair[] => speakingPairs(commonPairs(keysOf(before), keysOf(now)), before, now.length)

const WORDS_BY_CHANCE = 2

function sharedByBoth(one: readonly Unit[], other: readonly Unit[]): readonly Pair[] {
  const pairs = unitPairs(one, other)
  const count = (units: readonly Unit[]): number => units.filter(isSpeaking).length
  const isSame = one.length === other.length && pairs.length === one.length
  const words = count(pairs.map(([at]) => one[at] as Unit))
  const isAllOfOne = words > 0 && words === Math.min(count(one), count(other)) && pairs.every(([a, b], index) => index === 0 || (pairs[index - 1]?.[0] === a - 1 && pairs[index - 1]?.[1] === b - 1))
  return isSame || isAllOfOne || words > WORDS_BY_CHANCE ? pairs : []
}

const isSameMark = (one: Mark | undefined, other: Mark | undefined): boolean => (one && other ? one.eq(other) : one === other)

function settledMarks(base: readonly Mark[], now: Both<readonly Mark[]>): readonly Mark[] {
  const types = new Set([...base, ...now[0], ...now[1]].map(({ type }) => type))
  const inSet = (marks: readonly Mark[]) => (type: Mark['type']) => type.isInSet(marks)
  return [...types].reduce<readonly Mark[]>((marks, type) => settled(inSet(base)(type), both((side) => inSet(now[side])(type)), isSameMark)?.addToSet(marks) ?? marks, NO_MARKS)
}

const joinedMarks = (base: Unit, now: Both<Unit>): Unit => ({ ...now[0], cut: base.cut, marks: base.marks.map((marks, at) => settledMarks(marks, both((side) => now[side].marks[at] ?? NO_MARKS))) })

function wordsApart(units: readonly Unit[]): Unit[] {
  return units.flatMap((unit, at) => {
    const previous = units[at - 1]
    if (!previous || !isPlainWord(previous) || !isPlainWord(unit)) return [unit]
    const around = previous.marks[previous.marks.length - 1] ?? NO_MARKS
    return [{ key: ' ', marks: [around.filter((mark) => mark.isInSet(unit.marks[0] ?? NO_MARKS))], element: null, cut: null }, unit]
  })
}

export function mergedUnits(base: readonly Unit[], now: Both<readonly Unit[]>): Unit[] {
  const stays = both((side) => {
    const at = new Map(unitPairs(base, now[side]).map(([before, after]) => [now[side][after], before] as const))
    return (unit: Unit) => at.get(unit) ?? null
  })
  const units = inOrder(base, now, { stays, shared: sharedByBoth, isBlank }).flatMap(({ base: before, now: [one, other] }): Unit[] => {
    if (!before) return one && other ? [{ ...one, twin: other.cut }] : [one ?? other].filter((unit) => unit !== null)
    return one && other ? [joinedMarks(before, [one, other])] : []
  })
  return wordsApart(units)
}

export function mergedText(base: string, now: Both<string>, schema: Schema): string {
  const units = (text: string): Unit[] => (text === '' ? [] : unitsOf(schema.nodes.paragraph?.create(null, schema.text(text)) as PageNode))
  return mergedUnits(units(base), both((side) => units(now[side])))
    .map(({ key }) => key)
    .join('')
}

export function lineContent(units: readonly Unit[], type: NodeType): Fragment {
  const { schema } = type
  const isPlain = type.spec.code === true
  const nodes = units.flatMap(({ key, marks, element, cut }): PageNode[] => {
    if (cut) return []
    if (key === LINE_BREAK) return isPlain || !schema.nodes.hardBreak ? [schema.text(LINE_BREAK)] : [schema.nodes.hardBreak.create(null, null, marks[0])]
    if (element) return isPlain ? spoken(element) : [element.mark(marks[0] ?? NO_MARKS)]
    if (isPlain) return [schema.text(key)]
    return evenly(key, marks).map(({ text, set }) => schema.text(text, set))
  })
  return Fragment.fromArray(nodes)
}

const spoken = (element: PageNode): PageNode[] => {
  const words = String(element.attrs.label ?? element.attrs.value ?? '')
  return words === '' ? [] : [element.type.schema.text(words)]
}

function evenly(text: string, marks: readonly (readonly Mark[])[]): { text: string; set: readonly Mark[] }[] {
  const parts: { text: string; set: readonly Mark[] }[] = []
  for (let at = 0; at < text.length; at += 1) {
    const set = marks[at] ?? NO_MARKS
    const last = parts[parts.length - 1]
    if (last && Mark.sameSet(last.set, set)) last.text += text[at]
    else parts.push({ text: text[at] as string, set })
  }
  return parts
}
