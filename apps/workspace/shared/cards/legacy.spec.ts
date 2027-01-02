/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { modernizeDraftPath, modernizeAnswerCard } from './legacy'
import { STORED_DRAWINGS } from '@/features/cards/stored-drawings.fixtures'
import { answerCardSchema, validateAnswerCards } from './schemas'

const REFERENCE = { document: 'OIB-Richtlinie 2', section: 'Pkt. 2' }
const check = (limit: number) => ({ value: 2, unit: 'm', limit, op: '>=', status: 'ok' })

describe('cards stored before the English field names', () => {
  it('reads a fire access card with its old field names', () => {
    const stored = {
      type: 'fire_access_plan',
      title: 'Zufahrt',
      parcel_width_m: 20,
      parcel_depth_m: 30,
      building_width_m: 10,
      building_depth_m: 10,
      route_width: check(3),
      aufstellflaeche: { width: check(5), length: check(10) },
      walk_distance_to_entrance: check(80),
      gebaeudeklasse: 'GK 4',
      reference: REFERENCE,
    }
    const { drawing: card } = modernizeAnswerCard(stored) as { drawing: Record<string, unknown> }
    expect(card).toHaveProperty('staging_area')
    expect(card).toHaveProperty('building_class', 'GK 4')
    expect(card).not.toHaveProperty('aufstellflaeche')
    expect(card).not.toHaveProperty('gebaeudeklasse')
  })

  it('keeps the English name when a card carries both', () => {
    const { drawing: card } = modernizeAnswerCard({ type: 'fire_access_plan', gebaeudeklasse: 'GK 1', building_class: 'GK 4' }) as { drawing: unknown }
    expect(card).toMatchObject({ building_class: 'GK 4' })
    expect(card).not.toHaveProperty('gebaeudeklasse')
  })

  it('reads a railing context, a section marker, a draft path and a document source', () => {
    expect(modernizeAnswerCard({ type: 'guardrail_check', context: 'dachterrasse' })).toMatchObject({
      drawing: { context: 'roof_terrace' },
    })
    expect(
      modernizeAnswerCard({ type: 'building_section', markers: [{ kind: 'fluchtniveau' }, { kind: 'threshold' }] })
    ).toMatchObject({ drawing: { markers: [{ kind: 'escape_level' }, { kind: 'threshold' }] } })
    expect(modernizeAnswerCard({ type: 'document_draft', path: '/entwuerfe/a.md' })).toMatchObject({
      path: '/drafts/a.md',
    })
    expect(modernizeAnswerCard({ type: 'document_grid', documents: [{ source: 'buero' }, { source: 'projekt' }] })).toMatchObject({
      documents: [{ source: 'office' }, { source: 'project' }],
    })
    expect(
      modernizeAnswerCard({ type: 'file_operation_proposal', operations: [{ source: 'buero' }] })
    ).toMatchObject({ operations: [{ source: 'office' }] })
  })

  it('reads a profile change whose value was written as a whole fact as its plain value, which the card validates', () => {
    const stored = {
      type: 'project_profile_patch',
      title: 'Fluchtniveau',
      rationale: 'Laut Schnitt 25 m.',
      patch: [
        { op: 'add', path: '/facts/escape_level_m@bldg1', value: { value: 25, confidence: 'confirmed', source: 'onboarding' } },
        { op: 'remove', path: '/unknowns/0' },
      ],
    }
    const card = modernizeAnswerCard(stored)
    expect(card).toMatchObject({ patch: [{ value: 25 }, { op: 'remove', path: '/unknowns/0' }] })
    expect(answerCardSchema.safeParse(stored).success).toBe(false)
    expect(answerCardSchema.safeParse(card).success).toBe(true)
  })

  it('leaves a card it has no rule for, and what is not an object, as it is', () => {
    const calculation = { type: 'calculation', context: 'balkon', kind: 'projekt' }
    expect(modernizeAnswerCard(calculation)).toBe(calculation)
    expect(modernizeAnswerCard(null)).toBeNull()
    expect(modernizeAnswerCard('text')).toBe('text')
  })

  it('maps a draft path whichever way it is spelled, and nothing else', () => {
    expect(modernizeDraftPath('/entwuerfe/a.md')).toBe('/drafts/a.md')
    expect(modernizeDraftPath('entwuerfe/a.md')).toBe('drafts/a.md')
    expect(modernizeDraftPath(' /entwuerfe/a.md')).toBe('/drafts/a.md')
    expect(modernizeDraftPath('/drafts/a.md')).toBe('/drafts/a.md')
    expect(modernizeDraftPath('/elsewhere/a.md')).toBe('/elsewhere/a.md')
  })

  it('keeps every drawing an older answer stored, whole, alone and on a surface', () => {
    const drawings = Object.values(STORED_DRAWINGS)
    expect(validateAnswerCards(drawings)).toEqual(drawings.map((drawing) => ({ type: 'stored_drawing', drawing })))
    const { type, ...fields } = STORED_DRAWINGS.stair_diagram
    const surface = { type: 'surface', title: 'Haus B', components: [{ id: 'root', component: type, ...fields }] }
    expect(modernizeAnswerCard(surface)).toMatchObject({
      components: [{ id: 'root', component: 'stored_drawing', drawing: STORED_DRAWINGS.stair_diagram }],
    })
  })

  it('draws a stored draft card through the validator', () => {
    const [card] = validateAnswerCards([
      { type: 'document_draft', title: 'Notiz', path: '/entwuerfe/Notiz.md', bytes: 3, version: 1 },
    ])
    expect(card).toMatchObject({ type: 'document_draft', path: '/drafts/Notiz.md' })
  })

  it('maps a stored task card’s old kind, and leaves a current one', () => {
    expect(modernizeAnswerCard({ type: 'task_created', kind: 'einreichcheck', taskId: 't1' })).toEqual({
      type: 'task_created',
      kind: 'submission_check',
      taskId: 't1',
    })
    const current = { type: 'task_created', kind: 'submission_check', taskId: 't2' }
    expect(modernizeAnswerCard(current)).toBe(current)
  })
})
