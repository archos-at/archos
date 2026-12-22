import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import type { AnswerCard } from '@/shared/cards/schemas'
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

export interface ProposedDesign {
  readonly updatedId: string | null
  readonly from: string
  readonly design: DesignJson | null
  readonly readme: string | null
  /** Where in the design system the files it takes out of stored documents go. */
  readonly takenPaths: readonly string[]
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
    takenPaths: (Array.isArray(body.fromDocuments) ? body.fromDocuments : [])
      .map((taken) => record(taken).path)
      .filter((path): path is string => typeof path === 'string'),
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

export type DesignChange =
  | { kind: 'color'; slot: string; before: string; after: string }
  | { kind: 'series'; before: readonly string[]; after: readonly string[] }
  | { kind: 'face'; slot: string; before: string; after: string }
  | { kind: 'name'; after: string }
  | { kind: 'other' }

const valueOf = (design: DesignJson, slot: string): string =>
  ((design.color[slot] as ColorSlot | undefined)?.value ?? '').toLowerCase()
const seriesOf = (design: DesignJson): string[] =>
  ((design.color.series ?? []) as ColorSlot[]).map((entry) => entry.value.toLowerCase())
const familyOf = (design: DesignJson, slot: string): string =>
  (design.type as Record<string, FaceSlot>)[slot]?.family ?? ''

/** What the person sees change: every colour, chart series, face and the name, and whether anything else moves. */
export function changesBetween(before: DesignJson, after: DesignJson): DesignChange[] {
  const changes: DesignChange[] = []
  if (before.name !== after.name) changes.push({ kind: 'name', after: after.name })
  for (const slot of COLOR_SLOTS) {
    if (valueOf(before, slot) !== valueOf(after, slot))
      changes.push({
        kind: 'color',
        slot,
        before: valueOf(before, slot),
        after: valueOf(after, slot),
      })
  }
  if (seriesOf(before).join() !== seriesOf(after).join())
    changes.push({ kind: 'series', before: seriesOf(before), after: seriesOf(after) })
  for (const slot of FACE_SLOTS) {
    if (familyOf(before, slot) !== familyOf(after, slot))
      changes.push({
        kind: 'face',
        slot,
        before: familyOf(before, slot),
        after: familyOf(after, slot),
      })
  }
  const shown = (design: DesignJson) => {
    const copy = structuredClone(design) as unknown as Record<string, unknown>
    delete copy.name
    for (const slot of COLOR_SLOTS) delete (copy.color as Record<string, unknown>)[slot]
    delete (copy.color as Record<string, unknown>).series
    for (const slot of FACE_SLOTS)
      delete (copy.type as Record<string, Record<string, unknown> | undefined>)[slot]?.family
    return JSON.stringify(copy)
  }
  if (shown(before) !== shown(after)) changes.push({ kind: 'other' })
  return changes
}
