import type { GoldenAnswer, GoldenAnswerSource, GoldenCase, GoldenCaseExpected, GoldenCaseMustNot, GoldenCheck, GoldenScores } from '../wire/golden-case'

export function normalized(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('und').replace(/\s+/gu, ' ').trim()
}

const WORD = /[\p{L}\p{N}]/u

function phraseStarts(haystack: string, needle: string): number[] {
  const starts: number[] = []
  if (!needle) return starts
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack[at - 1] ?? ' '
    const after = haystack[at + needle.length] ?? ' '
    const openEdge = !(WORD.test(needle[0] ?? '') && WORD.test(before))
    const closeEdge = !(WORD.test(needle[needle.length - 1] ?? '') && WORD.test(after))
    if (openEdge && closeEdge) starts.push(at)
  }
  return starts
}

export function holdsPhrase(text: string, phrase: string): boolean {
  return phraseStarts(normalized(text), normalized(phrase)).length > 0
}

export const LABEL_REACH = 60
const CLAUSE_END = /[.!?;] /

export function holdsBound(text: string, phrases: readonly string[], labels: readonly string[], allLabels: readonly string[]): boolean {
  const haystack = normalized(text)
  const ends = (list: readonly string[]) => list.flatMap((label) => phraseStarts(haystack, normalized(label)).map((start) => ({ label, end: start + normalized(label).length })))
  const placed = ends(allLabels)
  const mine = new Set(labels)
  return phrases.some((phrase) =>
    phraseStarts(haystack, normalized(phrase)).some((start) => {
      const before = placed.filter((entry) => entry.end <= start && start - entry.end <= LABEL_REACH)
      const nearest = before.reduce<(typeof before)[number] | null>((best, entry) => (best === null || entry.end > best.end || (entry.end === best.end && entry.label.length > best.label.length) ? entry : best), null)
      return nearest !== null && mine.has(nearest.label) && !CLAUSE_END.test(haystack.slice(nearest.end, start))
    }),
  )
}

const holdsAny = (text: string, phrases: readonly string[]) => phrases.some((phrase) => holdsPhrase(text, phrase))

export interface GoldenTurn {
  question: string
  expected: GoldenCaseExpected
  mustNot: GoldenCaseMustNot[]
}

export function turnsOf(golden: Pick<GoldenCase, 'question' | 'expected' | 'mustNot' | 'followUps'>): GoldenTurn[] {
  return [
    { question: golden.question, expected: golden.expected, mustNot: golden.mustNot },
    ...(golden.followUps ?? []).map((followUp) => ({ question: followUp.question, expected: followUp.expected, mustNot: [...golden.mustNot, ...followUp.mustNot] })),
  ]
}

const sourceText = (source: GoldenAnswerSource) => [source.name, source.documentId, source.url, source.clause].filter(Boolean).join(' | ')

function valueChecks(golden: GoldenTurn, answer: GoldenAnswer): GoldenCheck[] {
  const allLabels = golden.expected.values.flatMap((value) => value.after ?? [])
  return golden.expected.values.map((value) => {
    const passed = value.after ? holdsBound(answer.text, value.anyOf, value.after, allLabels) : holdsAny(answer.text, value.anyOf)
    return {
      kind: 'value',
      id: value.label,
      passed,
      decides: value.grounding !== 'unconfirmed',
      detail: passed ? 'present' : value.after ? `none of ${value.anyOf.map((option) => `"${option}"`).join(', ')} stands right after ${value.after.map((label) => `"${label}"`).join(', ')}` : `none of ${value.anyOf.map((option) => `"${option}"`).join(', ')} is in the answer`,
    }
  })
}

function editionChecks(golden: GoldenTurn, answer: GoldenAnswer): GoldenCheck[] {
  const edition = golden.expected.edition
  if (!edition) return []
  const passed = holdsAny(answer.text, edition.anyOf) || answer.sources.some((source) => holdsAny(source.name, edition.anyOf))
  return [
    {
      kind: 'edition',
      id: edition.editionKey,
      passed,
      decides: edition.grounding !== 'unconfirmed',
      detail: passed ? 'named' : 'neither the answer nor a cited source names the edition',
    },
  ]
}

function citationChecks(golden: GoldenTurn, answer: GoldenAnswer): GoldenCheck[] {
  return golden.expected.citations.map((citation) => {
    const names = [citation.designation, ...citation.alsoKnownAs]
    const cited = answer.sources.filter((source) => source.kind === 'building_law' && holdsAny(sourceText(source), names))
    const located = citation.locus === null || holdsPhrase(answer.text, citation.locus) || cited.some((source) => holdsPhrase(sourceText(source), citation.locus ?? ''))
    const passed = cited.length > 0 && located
    return {
      kind: 'citation',
      id: citation.designation,
      passed,
      decides: citation.grounding !== 'unconfirmed',
      detail: passed ? 'resolves' : cited.length === 0 ? 'no cited building-law passage carries the designation' : `the locus "${citation.locus}" is neither in the answer nor on the source`,
    }
  })
}

function recordsStateApplies(rule: Extract<GoldenCaseMustNot, { kind: 'phrase' }>, answer: GoldenAnswer): boolean {
  return rule.whenRecords === 'any' || (rule.whenRecords === 'released') === answer.recordsReleased
}

function violation(rule: GoldenCaseMustNot, answer: GoldenAnswer): string | null {
  if (rule.kind === 'source') {
    const hit = answer.sources.find((source) => source.kind !== undefined && rule.sourceKinds.includes(source.kind) && (rule.naming.length === 0 || holdsAny(sourceText(source), rule.naming)))
    return hit ? `cites "${hit.name}" (${hit.kind})` : null
  }
  if (!recordsStateApplies(rule, answer)) return null
  const level = answer.confidence?.level
  if (rule.whenConfidence.length > 0 && !(level && rule.whenConfidence.includes(level))) return null
  const text = rule.in === 'confidence_reason' ? (answer.confidence?.reason ?? '') : answer.text
  const found = rule.anyOf.find((phrase) => holdsPhrase(text, phrase))
  return found ? `"${found}" in the ${rule.in === 'confidence_reason' ? 'confidence reason' : 'answer'}` : null
}

function mustNotChecks(golden: GoldenTurn, answer: GoldenAnswer): GoldenCheck[] {
  return golden.mustNot.map((rule) => {
    const why = violation(rule, answer)
    return { kind: 'must_not', id: rule.id, passed: why === null, decides: true, detail: why ?? 'kept' }
  })
}

const share = (checks: readonly GoldenCheck[]) => Math.round((checks.filter((check) => check.passed).length / checks.length) * 10_000) / 10_000

export interface ScoredCase {
  passed: boolean
  checks: GoldenCheck[]
  scores: GoldenScores
  unconfirmed: number
  unverified: boolean
}

function scoreTurn(turn: GoldenTurn, answer: GoldenAnswer, passedScore: 'golden-case-passed' | 'golden-turn-passed'): ScoredCase {
  const values = valueChecks(turn, answer)
  const edition = editionChecks(turn, answer)
  const citations = citationChecks(turn, answer)
  const mustNot = mustNotChecks(turn, answer)
  return verdict([...values, ...edition, ...citations, ...mustNot], passedScore)
}

function verdict(checks: GoldenCheck[], passedScore: 'golden-case-passed' | 'golden-turn-passed'): ScoredCase {
  const unverified = !checks.some((check) => check.decides)
  const passed = !unverified && checks.every((check) => check.passed || !check.decides)
  const values = checks.filter((check) => check.kind === 'value')
  const citations = checks.filter((check) => check.kind === 'citation')
  const scores: GoldenScores = {
    [passedScore]: passed,
    'golden-must-not-violations': checks.filter((check) => check.kind === 'must_not' && !check.passed).length,
  }
  if (values.length > 0) scores['golden-expected-values'] = share(values)
  if (citations.length > 0) {
    scores['claim-citation-resolves'] = citations.every((check) => check.passed)
  }
  return { passed, checks, scores, unconfirmed: checks.filter((check) => !check.decides).length, unverified }
}

export function scoreGoldenCase(golden: GoldenCase, answer: GoldenAnswer): ScoredCase {
  return scoreTurn(turnsOf(golden)[0] as GoldenTurn, answer, 'golden-case-passed')
}

export function scoreGoldenTurn(golden: GoldenCase, index: number, answer: GoldenAnswer): ScoredCase {
  const turn = turnsOf(golden)[index]
  if (!turn) throw new Error(`golden case ${golden.key} has no turn ${index + 1}`)
  return scoreTurn(turn, answer, 'golden-turn-passed')
}

export function scoreGoldenConversation(turns: readonly Pick<ScoredCase, 'checks'>[]): ScoredCase {
  return verdict(
    turns.flatMap((scored, index) => scored.checks.map((check) => ({ ...check, turn: index + 1 }))),
    'golden-case-passed',
  )
}
