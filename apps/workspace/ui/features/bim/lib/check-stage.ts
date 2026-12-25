import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { sentences } from './rule-reading'
import { cutOverFloor, type BimSection, type BimViewerCameraState } from './viewer-camera'
import type { BimHighlightStatus } from './model-index'

/** One element a requirement is open on, with the number it carries in the list and on the model. */
export interface CheckFinding {
  ruleId: string
  globalId: string
  number: number
  name: string
  storeyName: string | null
  measured: string | null
  misses: string | null
  /** What a person would write down to hand this on: the element, what is wrong with it and what asks for it. */
  note: string
  status: Extract<BimHighlightStatus, 'fail' | 'info'>
}

export interface RuleWords {
  source: (rule: BimRuleResultWithConfirmation) => string
  required: (rule: BimRuleResultWithConfirmation) => string
  undecidable: string
}

const found = (verdict: BimRuleResultWithConfirmation['failures'][number], required: string): string =>
  verdict.measured ? `${[verdict.measured, verdict.misses].filter(Boolean).join(', ')}. ${required}.` : sentences(verdict.reading)

export function checkFindings(rules: readonly BimRuleResultWithConfirmation[], words: RuleWords): CheckFinding[] {
  return rules
    .flatMap((rule) =>
      [...rule.failures, ...rule.unknowns].map((verdict) => ({
        ruleId: rule.ruleId,
        globalId: verdict.globalId,
        name: verdict.name ?? verdict.globalId,
        storeyName: verdict.storeyName,
        measured: verdict.measured ?? null,
        misses: verdict.status === 'fail' ? (verdict.misses ?? null) : words.undecidable,
        note: `${[verdict.name ?? verdict.globalId, verdict.storeyName].filter(Boolean).join(', ')}: ${found(verdict, words.required(rule))} ${words.source(rule)}`,
        status: verdict.status === 'fail' ? ('fail' as const) : ('info' as const),
      })),
    )
    .map((finding, index) => ({ ...finding, number: index + 1 }))
}

/** Cut open just over the floor the findings share, so all of them are seen; over several floors nothing is cut and the rest turns to glass. */
export function checkCut(findings: readonly CheckFinding[], floorOf: (storey: string | null) => number | null): BimSection | null {
  const floors = new Set(findings.map((finding) => floorOf(finding.storeyName)))
  const [floor] = floors
  return floors.size === 1 && floor !== null ? { atMetres: cutOverFloor(floor), flipped: false } : null
}

export const checkCamera = (section: BimSection | null): BimViewerCameraState => ({ view: 'iso', orthographic: false, section })

export const findingWords = ({ name, measured, misses }: CheckFinding): string => [name, misses ?? measured].filter(Boolean).join(' · ')
