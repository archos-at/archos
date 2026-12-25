import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'

const text = z.string().nullable().optional()

const verdictSchema = z.object({ globalId: z.string(), name: text, storeyName: text, reading: z.string() })
const ruleSchema = z.object({
  clause: z.string(),
  'richtlinie': z.string().optional(),
  titleDe: z.string(),
  thresholdDe: z.string(),
  applicable: z.boolean(),
  failed: z.number(),
  undecidable: z.number(),
  failures: z.array(verdictSchema),
  unknowns: z.array(verdictSchema),
}).transform(({ ['richtlinie']: guideline, ...rule }) => ({ ...rule, guideline }))
const elementSchema = z.object({ globalId: z.string(), name: text, storeyName: text, ifcType: z.string(), typeName: text })
const value = z.union([z.string(), z.number(), z.boolean(), z.null()]).catch(null)
const elementDetailSchema = elementSchema.extend({
  materials: z.array(z.string()).catch([]),
  properties: z.record(z.string(), z.record(z.string(), value)).catch({}),
  quantities: z.record(z.string(), z.record(z.string(), value)).catch({}),
})

const unit = z.object({ symbol: z.string() }).nullable().catch(null)

const resultSchema = z.object({
  op: z.string(),
  model: z.object({ id: z.string(), filename: z.string() }),
  summary: z.string(),
  total: z.number().optional(),
  units: z.object({ length: unit, area: unit, volume: unit }).optional().catch(undefined),
  compliance: z.array(ruleSchema).optional(),
  elements: z.array(elementSchema).optional(),
  element: elementDetailSchema.nullable().optional(),
  schedule: z
    .object({
      units: z.object({ area: z.string() }).optional(),
      storeys: z.array(
        z.object({ storeyName: z.string(), rooms: z.array(z.object({ globalId: z.string(), name: z.string(), netFloorArea: z.number().nullable() })), netFloorArea: z.number().nullable() }),
      ),
      totals: z.object({ rooms: z.number(), netFloorArea: z.number().nullable() }),
    })
    .optional(),
})

export type Standing = 'fail' | 'unknown' | 'shown'

export interface NamedElement {
  globalId: string
  name: string | null
  storey: string | null
  type: string | null
  /** What the answer says about it: a check's reading, a type. */
  says: string | null
  /** Its floor area, in the model’s own unit. */
  area: number | null
  standing: Standing
}

export interface ElementGroup {
  key: string
  standing: Standing
  title: string | null
  note: string | null
  area: number | null
  elements: NamedElement[]
  total: number
}

export interface ModelAnswer {
  modelId: string
  file: string
  summary: string
  kind: 'check' | 'rooms' | 'elements' | 'facts'
  groups: ElementGroup[]
  failed: number
  undecided: number
  rooms: { count: number; area: number | null } | null
  areaUnit: string
}

export const plainType = (ifcType: string): string => ifcType.replace(/^Ifc/, '').replace(/(StandardCase|ElementedCase)$/, '')

type Result = z.infer<typeof resultSchema>

function checkGroups(rules: NonNullable<Result['compliance']>): ElementGroup[] {
  const applicable = rules.filter((rule) => rule.applicable)
  const groupOf = (standing: 'fail' | 'unknown') =>
    applicable.flatMap((rule, index): ElementGroup[] => {
      const found = standing === 'fail' ? rule.failures : rule.unknowns
      if (found.length === 0) return []
      return [
        {
          key: `${standing}-${index}`,
          standing,
          title: rule.titleDe,
          note: [rule.thresholdDe, [rule.guideline, rule.clause].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
          area: null,
          total: standing === 'fail' ? rule.failed : rule.undecidable,
          elements: found.map((one) => ({ globalId: one.globalId, name: one.name ?? null, storey: one.storeyName ?? null, type: null, says: one.reading, area: null, standing })),
        },
      ]
    })
  return [...groupOf('fail'), ...groupOf('unknown')]
}

function groupsOf(result: Result): ElementGroup[] {
  if (result.compliance) return checkGroups(result.compliance)
  if (result.schedule) {
    return result.schedule.storeys.map((storey, index) => ({
      key: `rooms-${index}`,
      standing: 'shown',
      title: storey.storeyName,
      note: null,
      area: storey.netFloorArea,
      total: storey.rooms.length,
      elements: storey.rooms.map((room) => ({ globalId: room.globalId, name: room.name, storey: storey.storeyName, type: 'IfcSpace', says: null, area: room.netFloorArea, standing: 'shown' })),
    }))
  }
  const listed = result.elements ?? (result.element ? [result.element] : [])
  if (listed.length === 0) return []
  return [
    {
      key: 'elements',
      standing: 'shown',
      title: null,
      note: null,
      area: null,
      total: result.total ?? listed.length,
      elements: listed.map((one) => ({ globalId: one.globalId, name: one.name ?? null, storey: one.storeyName ?? null, type: one.ifcType, says: one.typeName ?? null, area: null, standing: 'shown' })),
    },
  ]
}

export function modelOfResult(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): ModelAnswer | null {
  if (result.isError) return null
  const parsed = resultSchema.safeParse(result.structuredContent)
  if (!parsed.success) return null
  const { model, summary, compliance = [], schedule } = parsed.data
  const groups = groupsOf(parsed.data)
  const checked = compliance.filter((rule) => rule.applicable)
  return {
    modelId: model.id,
    file: model.filename,
    summary,
    kind: parsed.data.compliance ? 'check' : schedule ? 'rooms' : groups.length > 0 ? 'elements' : 'facts',
    groups,
    failed: checked.reduce((sum, rule) => sum + rule.failed, 0),
    undecided: checked.reduce((sum, rule) => sum + rule.undecidable, 0),
    areaUnit: schedule?.units?.area || 'm²',
    rooms: schedule ? { count: schedule.totals.rooms, area: schedule.totals.netFloorArea } : null,
  }
}

export interface Fact {
  name: string
  value: string | number | boolean
  unit: string | null
}

const MOST_FACTS = 12
const SAYS_NOTHING_HERE = new Set(['Reference'])
const DIMENSIONS = [
  [/Area$/, 'area'],
  [/Volume$/, 'volume'],
  [/(Height|Width|Length|Depth|Thickness|Perimeter)$/, 'length'],
] as const

/** What the model publishes about one element: its make-up, its measured quantities in their unit, then its common properties. */
export function factsOfResult(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): Fact[] | null {
  const parsed = resultSchema.safeParse(result.structuredContent)
  if (!parsed.success || !parsed.data.element) return null
  const { element, units } = parsed.data
  const unitOf = (name: string): string | null => {
    const dimension = DIMENSIONS.find(([ending]) => ending.test(name))?.[1]
    return (dimension && units?.[dimension]?.symbol) ?? null
  }
  const common = Object.entries(element.properties).flatMap(([set, entries]) => (/^Pset_\w+Common$/.test(set) ? Object.entries(entries) : []))
  const measured = Object.values(element.quantities).flatMap((entries) => Object.entries(entries))
  const facts: Fact[] = [
    ...(element.materials.length > 0 ? [{ name: 'Material', value: element.materials.join(', '), unit: null }] : []),
    ...measured.flatMap(([name, value]) => (value === null ? [] : [{ name, value, unit: unitOf(name) }])),
    ...common.flatMap(([name, value]) => (value === null || value === '' || SAYS_NOTHING_HERE.has(name) ? [] : [{ name, value, unit: null }])),
  ]
  return [...new Map(facts.map((fact) => [fact.name, fact])).values()].slice(0, MOST_FACTS)
}
