import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import type { AnswerCard } from '@/shared/cards/schemas'
import { LANGUAGE_AXES, languageOf, withUsage } from '@/shared/document-design/compiler/language.mjs'
import { COLOR_SLOTS, FACE_SLOTS } from '@/shared/document-design/compiler/slots.mjs'

type DrawnWrite = 'create' | 'update'

function drawnWrite(operation: string, input: Record<string, unknown>): DrawnWrite | null {
  if (operation === 'design-system-create') return 'create'
  if (operation === 'design-system-update') return 'update'
  if (operation !== 'design-system-change') return null
  return input.act === 'create' || input.act === 'update' ? input.act : null
}

export const isDrawnDesign = (operation: string, input: Record<string, unknown>): boolean =>
  drawnWrite(operation, input) !== null

export interface TakenFile {
  readonly documentId: string
  readonly path: string
}

export interface ProposedDesign {
  readonly updatedId: string | null
  readonly from: string
  readonly design: DesignJson | null
  readonly readme: string | null
  readonly taken: readonly TakenFile[]
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export function proposedDesignOf(
  operation: string,
  input: Record<string, unknown>
): ProposedDesign | null {
  const write = drawnWrite(operation, input)
  if (write === null) return null
  const body = record(input.body)
  const params = record(input.params)
  const design = record(body.design)
  return {
    updatedId:
      write === 'update' && typeof params.id === 'string' ? params.id : null,
    from: typeof body.from === 'string' ? body.from : 'platform-default',
    design:
      typeof design.name === 'string' && design.color ? (design as unknown as DesignJson) : null,
    readme: typeof body.readme === 'string' ? body.readme : null,
    taken: (Array.isArray(body.fromDocuments) ? body.fromDocuments : [])
      .map((file) => record(file) as Partial<TakenFile>)
      .filter((file): file is TakenFile => typeof file.path === 'string' && typeof file.documentId === 'string'),
  }
}

const targetOf = (operation: string, input: Record<string, unknown>): string => {
  const { updatedId } = proposedDesignOf(operation, input) ?? {}
  if (updatedId) return updatedId
  const { projectId } = record(input.body)
  return typeof projectId === 'string' ? `new:${projectId}` : 'new:office'
}

interface AnswerWithCards {
  readonly cards?: readonly (AnswerCard | undefined)[]
}

/** Whether the conversation holds a later draft of the same design system, so this one is an earlier version. */
export function followedByNewerDraft(
  messages: readonly AnswerWithCards[],
  proposalId: string
): boolean {
  const drafts = messages
    .flatMap((message) => message.cards ?? [])
    .filter((card) => card?.type === 'operation_proposal')
    .filter((card) => isDrawnDesign(card.operation, card.input ?? {}))
  const at = drafts.findIndex((card) => card.proposal_id === proposalId)
  if (at === -1) return false
  const target = targetOf(drafts[at].operation, drafts[at].input ?? {})
  return drafts
    .slice(at + 1)
    .some(
      (card) =>
        card.proposal_id !== proposalId && targetOf(card.operation, card.input ?? {}) === target
    )
}

const NAMED_COLORS: ReadonlySet<string> = new Set(['accent', 'ink', 'text', 'paper'])
const QUIET_TEXT: ReadonlySet<string> = new Set(['muted', 'faint'])

export type DesignPart =
  | 'quietText'
  | 'tints'
  | 'mono'
  | 'weights'
  | 'sizes'
  | 'page'
  | 'slideMargins'
  | 'logo'
  | 'letterhead'
  | 'templates'
  | 'fontFiles'
  | 'licences'
  | 'purposes'
  | 'details'

export type DesignChange =
  | { kind: 'color'; slot: string; before: string; after: string }
  | { kind: 'series'; before: readonly string[]; after: readonly string[] }
  | { kind: 'typeface'; before: string; after: string }
  | { kind: 'language'; axis: string; after: string }

export interface DesignChanges {
  readonly shown: readonly DesignChange[]
  readonly also: readonly DesignPart[]
}

const valueOf = (design: DesignJson, slot: string): string =>
  ((design.color[slot] as ColorSlot | undefined)?.value ?? '').toLowerCase()
const seriesOf = (design: DesignJson): string[] =>
  ((design.color.series ?? []) as ColorSlot[]).map((entry) => entry.value.toLowerCase())
const faceOf = (design: DesignJson, slot: string): Partial<FaceSlot> =>
  (design.type as Record<string, FaceSlot | undefined>)[slot] ?? {}
const typefaceNamed = (design: DesignJson): string => [
  ...new Set(['heading', 'body'].map((slot) => faceOf(design, slot).family ?? '')),
].join(' / ')

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, inner]) => [key, sorted(inner)]))
      : value

const KNOWN_KEYS: ReadonlySet<string> = new Set(['name', 'color', 'type', 'page', 'slide', 'assets', 'templates', 'language'])

const PARTS: Readonly<Record<Exclude<DesignPart, 'purposes'>, (design: DesignJson) => unknown>> = {
  quietText: (design) => [...QUIET_TEXT].map((slot) => valueOf(design, slot)),
  tints: (design) =>
    COLOR_SLOTS.filter((slot) => !NAMED_COLORS.has(slot) && !QUIET_TEXT.has(slot)).map((slot) => valueOf(design, slot)),
  mono: (design) => faceOf(design, 'mono').family,
  weights: (design) => FACE_SLOTS.map((slot) => faceOf(design, slot).weight),
  sizes: (design) => [design.type.print, design.type.slide],
  page: (design) => design.page,
  slideMargins: (design) => design.slide,
  logo: (design) => design.assets.logo,
  letterhead: (design) => design.assets.letterhead,
  templates: (design) => design.templates,
  fontFiles: (design) => FACE_SLOTS.map((slot) => [faceOf(design, slot).files, faceOf(design, slot).officeFallback]),
  licences: (design) => FACE_SLOTS.map((slot) => faceOf(design, slot).licence),
  details: (design) => Object.fromEntries(Object.entries(design).filter(([key]) => !KNOWN_KEYS.has(key))),
}

const differs = (before: unknown, after: unknown): boolean =>
  JSON.stringify(sorted(before)) !== JSON.stringify(sorted(after))

const purposesOf = (design: DesignJson): unknown => [
  COLOR_SLOTS.map((slot) => (design.color[slot] as ColorSlot | undefined)?.usage),
  FACE_SLOTS.map((slot) => faceOf(design, slot).usage),
]
const seriesPurposesOf = (design: DesignJson): unknown =>
  ((design.color.series ?? []) as ColorSlot[]).map((entry) => entry.usage)

const movesPurposes = (before: DesignJson, after: DesignJson): boolean =>
  differs(purposesOf(withUsage({ ...before, language: after.language })), purposesOf(withUsage(after))) ||
  (!differs(seriesOf(before), seriesOf(after)) && differs(seriesPurposesOf(before), seriesPurposesOf(after)))

/** Everything a draft changes, so nobody applies something they were not told of. */
export function changesBetween(before: DesignJson, after: DesignJson): DesignChanges {
  const shown: DesignChange[] = COLOR_SLOTS.filter(
    (slot) => NAMED_COLORS.has(slot) && valueOf(before, slot) !== valueOf(after, slot)
  ).map((slot) => ({ kind: 'color', slot, before: valueOf(before, slot), after: valueOf(after, slot) }))
  if (differs(seriesOf(before), seriesOf(after)))
    shown.push({ kind: 'series', before: seriesOf(before), after: seriesOf(after) })
  const [typeface, next] = [typefaceNamed(before), typefaceNamed(after)]
  if (typeface !== next) shown.push({ kind: 'typeface', before: typeface, after: next })
  const [spoken, spokenNext] = [languageOf(before), languageOf(after)]
  for (const axis of LANGUAGE_AXES) if (spoken[axis] !== spokenNext[axis] && (axis !== 'logo' || after.assets.logo)) shown.push({ kind: 'language', axis, after: spokenNext[axis] })
  const comesWithTypeface: ReadonlySet<DesignPart> = new Set(typeface === next ? [] : ['weights', 'fontFiles'])
  const also: DesignPart[] = (Object.keys(PARTS) as (keyof typeof PARTS)[]).filter(
    (part) => !comesWithTypeface.has(part) && differs(PARTS[part](before), PARTS[part](after))
  )
  if (movesPurposes(before, after)) also.push('purposes')
  return { shown, also }
}

const LOOK_BEARING = /\.(docx|pdf|pptx|xlsx)$/i

export function newestFileTitle(messages: readonly AnswerWithCards[]): string | null {
  return (
    messages
      .flatMap((message) => message.cards ?? [])
      .flatMap((card) => (card?.type === 'document_draft' && LOOK_BEARING.test(card.path) ? [card.title] : []))
      .at(-1) ?? null
  )
}

/** Whether an answer shows a drafted look, which then speaks for itself. */
export const holdsDrawnDesign = (cards: readonly (AnswerCard | undefined)[] | undefined): boolean =>
  (cards ?? []).some((card) => card?.type === 'operation_proposal' && isDrawnDesign(card.operation, card.input ?? {}))
