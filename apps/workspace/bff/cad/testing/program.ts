import { createHash, randomUUID } from 'node:crypto'
import type { CadTrail, CadUndone } from '../take-back-wire'
import type { CadCallKind, CadChangeInput, CadChangeRow, CadOutdatedZone, CadResult } from '../wire'

type Fields = Record<string, unknown>

export interface ModelElement {
  type: string
  elementId: string
  properties: Record<string, string | null>
  formulas?: Record<string, string>
  overwritten?: Set<string>
  details: Fields
}

const KNOWN_FIELDS = new Set(['title', 'properties', 'steps', 'basis'])
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const failed = (code: 'drift' | 'refused' | 'invalid' | 'archicad' | 'unavailable', message: string): CadResult => ({
  outcome: 'failed',
  error: { code, message, changed: 'none' },
})

/** A CAD program with a model of its own: what it previews, writes and refuses follows from its elements. */
export class FakeProgram {
  readonly elements = new Map<string, ModelElement>()
  readonly asked: { kind: CadCallKind; input: Fields }[] = []
  undoSteps: string[] = []
  answerNextWriteWith: CadResult | null = null
  /** An older connector names a modified element without its fields, and knows nothing of `alsoChanged`. */
  speaksOldAnswers = false
  alsoChanged: CadChangeRow[] = []
  picture: Fields = {}
  zonesBeside: CadOutdatedZone[] = []
  answerZonesWith: CadResult | null = null
  undoesByName = false
  editedSince: string[] = []
  staysOtherwise: string[] = []
  private readonly formers: string[] = []

  add(guid: string, element: Partial<ModelElement> & Pick<ModelElement, 'type' | 'elementId'>): void {
    this.elements.set(guid, { properties: {}, details: {}, ...element })
  }

  answer(kind: CadCallKind, input: Fields): CadResult {
    this.asked.push({ kind, input })
    if (kind === 'call') return { outcome: 'completed', result: { answer: this.describe(input), nextPageToken: null } }
    if (kind === 'zones') return this.answerZonesWith ?? { outcome: 'completed', result: { updatedZones: this.zonesBeside, outdatedZones: [] } }
    if (kind === 'undo') return { outcome: 'completed', result: this.undo(input.trail as CadTrail) }
    if (kind === 'elements') return { outcome: 'completed', result: this.walk(input) }
    if (kind !== 'rehearse' && kind !== 'apply') return { outcome: 'completed', result: {} }
    const unknown = Object.keys(input).filter((name) => !KNOWN_FIELDS.has(name))
    if (unknown.length > 0) return failed('invalid', `Extra inputs are not permitted: ${unknown.join(', ')}`)
    const change = input as unknown as CadChangeInput & { basis?: string }
    const rows = this.rowsOf(change)
    if (typeof rows === 'string') return failed('refused', rows)
    const basis = this.basisOf(change, rows)
    if (kind === 'rehearse') return { outcome: 'completed', result: { basis, changes: rows, unchanged: 0, ...this.picture } }
    if (this.answerNextWriteWith) {
      const answer = this.answerNextWriteWith
      this.answerNextWriteWith = null
      return answer
    }
    if (basis !== change.basis) return failed('drift', 'The model changed since the preview.')
    const former = this.kept()
    const written = this.write(change, rows)
    this.undoSteps.push(change.title)
    this.formers.push(former)
    const trail = { name: change.title, steps: [change.title], before: {}, after: {} }
    return {
      outcome: 'completed',
      result: { changes: written, verified: written.length, unverified: 0, undoName: change.title, ...(this.undoesByName ? { trail, takeBack: 'whole', stays: [] } : {}), ...(this.speaksOldAnswers ? {} : { alsoChanged: this.alsoChanged }), ...(this.zonesBeside.length > 0 ? { outdatedZones: this.zonesBeside, zonesFollow: true } : {}) },
    }
  }

  get writes(): Fields[] {
    return this.asked.filter(({ kind }) => kind === 'apply').map(({ input }) => input)
  }

  somebodyElseDoes(step: string): void {
    this.undoSteps.push(step)
    this.formers.push(this.kept())
  }

  private kept(): string {
    return JSON.stringify([...this.elements].map(([guid, { overwritten, ...element }]) => [guid, { ...element, overwritten: [...(overwritten ?? [])] }]))
  }

  private undo({ steps }: CadTrail): CadUndone {
    if (this.undoSteps.at(-1) !== steps.at(-1)) return { takenBack: false, why: 'not_last', elements: this.editedSince }
    for (const _ of steps) this.undoSteps.pop()
    const former = steps.map(() => this.formers.pop()).at(-1) ?? '[]'
    this.elements.clear()
    for (const [guid, element] of JSON.parse(former)) this.elements.set(guid, { ...element, overwritten: new Set(element.overwritten) })
    return this.staysOtherwise.length > 0 ? { takenBack: false, why: 'differs', elements: this.staysOtherwise } : { takenBack: true, why: null, elements: [] }
  }

  /** Its elements stand in a circle, in the order they were added. */
  private walk(input: Fields): Fields {
    const types = input.types as string[] | undefined
    const start = isRecord(input.walk) ? input.walk.startAt : null
    const rows = [...this.elements].filter(([, { type }]) => !types || types.includes(type)).map(([guid, { type, elementId, properties }]) => ({ guid, type, elementId, story: 0, values: properties }))
    const at = Math.max(0, rows.findIndex(({ guid }) => guid === start))
    return { rows: [...rows.slice(at), ...rows.slice(0, at)], total: rows.length }
  }

  private describe(input: Fields): Fields {
    const params = input.params as { elements: { elementId: { guid: string } }[] }
    return {
      detailsOfElements: params.elements.map(({ elementId }) => {
        const element = this.elements.get(elementId.guid)
        return element ? { type: element.type, id: element.elementId, details: { ...element.details } } : { error: { code: 1, message: 'not found' } }
      }),
    }
  }

  private itemsOf(step: CadChangeInput['steps'][number]): Fields[] {
    return Object.values(step.params).flatMap((value) => (Array.isArray(value) ? value.filter(isRecord) : []))
  }

  private guidOf(item: Fields): string {
    return String(isRecord(item.elementId) ? item.elementId.guid : '')
  }

  private rowsOf(change: CadChangeInput): CadChangeRow[] | string {
    const rows: CadChangeRow[] = []
    const row = (guid: string | null, element: ModelElement | null, over: Partial<CadChangeRow>): CadChangeRow => ({
      guid,
      type: element?.type ?? null,
      elementId: element?.elementId ?? null,
      story: 0,
      action: 'set',
      field: null,
      before: null,
      after: null,
      ...over,
    })
    for (const { guid, property, value, useDefault = false } of change.properties) {
      const element = this.elements.get(guid)
      if (!element) return `No element ${guid}`
      const before = element.properties[property] ?? null
      const formula = element.formulas?.[property]
      const wasCalculated = formula !== undefined && !element.overwritten?.has(property)
      const said = this.speaksOldAnswers ? {} : { beforeStatus: wasCalculated ? ('calculated' as const) : ('own' as const) }
      const after = useDefault ? formula : value
      if (before !== after || wasCalculated !== useDefault) rows.push(row(guid, element, { field: property, before, after, ...said }))
    }
    for (const step of change.steps) {
      for (const item of this.itemsOf(step)) {
        if (step.command.startsWith('elements_create_')) {
          rows.push(row(null, null, { type: 'Wall', action: 'create' }))
          continue
        }
        const guid = this.guidOf(item)
        const element = this.elements.get(guid)
        if (!element) return `No element ${guid}`
        if (step.command === 'elements_delete_elements') {
          rows.push(row(guid, element, { action: 'delete' }))
          continue
        }
        const { elementId: _id, ...fields } = item
        const changed = Object.entries(fields).filter(([name, value]) => element.details[name] !== value)
        if (this.speaksOldAnswers) rows.push(...(changed.length > 0 ? [row(guid, element, { action: 'modify' })] : []))
        else rows.push(...changed.map(([field, after]) => row(guid, element, { action: 'modify', field, before: element.details[field] ?? null, after })))
      }
    }
    return rows
  }

  private basisOf(change: CadChangeInput, rows: CadChangeRow[]): string {
    const touched = [...new Set(rows.flatMap((row) => row.guid ?? []))].map((guid) => this.elements.get(guid)?.details)
    return createHash('sha256').update(JSON.stringify([change.properties, change.steps, rows, touched])).digest('hex')
  }

  private write(change: CadChangeInput, rows: CadChangeRow[]): CadChangeRow[] {
    for (const { guid, property, value, useDefault } of change.properties) {
      const element = this.elements.get(guid)
      if (!element) continue
      element.properties[property] = useDefault ? (element.formulas?.[property] ?? null) : String(value)
      if (useDefault) element.overwritten?.delete(property)
      else (element.overwritten ??= new Set()).add(property)
    }
    const made: string[] = []
    for (const step of change.steps) {
      for (const item of this.itemsOf(step)) {
        const { elementId: _id, ...fields } = item
        if (step.command.startsWith('elements_create_')) {
          const guid = randomUUID()
          this.add(guid, { type: 'Wall', elementId: `NEU-${made.length + 1}`, details: fields })
          made.push(guid)
        } else if (step.command === 'elements_delete_elements') this.elements.delete(this.guidOf(item))
        else Object.assign(this.elements.get(this.guidOf(item))?.details ?? {}, fields)
      }
    }
    return rows.map((row) => (row.action === 'create' ? { ...row, guid: made.shift() ?? null } : row))
  }
}
