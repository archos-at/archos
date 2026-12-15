import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { COLOR_SLOTS, FACE_SLOTS } from '@/shared/document-design/compiler/slots.mjs'

const DRAWN = new Set(['design-system-update', 'design-system-create'])

/** A proposed write the chat shows as the look it makes, not as its JSON. */
const isDesignSystemProposal = (operation: string): boolean => DRAWN.has(operation)

export interface ProposedDesign {
  readonly updatedId: string | null
  /** What a new system starts from (`from`, the brand default when absent). */
  readonly from: string
  readonly design: DesignJson | null
  readonly readme: string | null
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export function proposedDesignOf(
  operation: string,
  input: Record<string, unknown>
): ProposedDesign | null {
  if (!isDesignSystemProposal(operation)) return null
  const body = record(input.body)
  const params = record(input.params)
  const design = record(body.design)
  return {
    updatedId:
      operation === 'design-system-update' && typeof params.id === 'string' ? params.id : null,
    from: typeof body.from === 'string' ? body.from : 'platform-default',
    design:
      typeof design.name === 'string' && design.color ? (design as unknown as DesignJson) : null,
    readme: typeof body.readme === 'string' ? body.readme : null,
  }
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
