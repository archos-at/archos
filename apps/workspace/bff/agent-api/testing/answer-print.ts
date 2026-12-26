import { type Field, type Shape, unionOf } from './answer-types'

const LITERALS_SHOWN = 6
const RECORDS_IN_UNION = 3
const NAMED_RECORDS = 8
const FIELDS_SHOWN = 40
const INLINE_CHARS = 60
const LINE_CHARS = 110
const TOTAL_CHARS = 2_600

type RecordShape = Extract<Shape, { kind: 'record' }>

type Scope = ReadonlyMap<string, string>

interface Defined {
  readonly name: string
  readonly record: RecordShape
  readonly scope: Scope
}

const isWord = (shape: Shape, of: string): boolean => shape.kind === 'word' && shape.word === of

function singular(field: string): string {
  const name = `${field.charAt(0).toUpperCase()}${field.slice(1)}`
  if (/ies$/.test(name)) return `${name.slice(0, -3)}y`
  return /[^s]s$/.test(name) ? name.slice(0, -1) : name
}

class Printer {
  private readonly names = new Map<string, string>()
  private readonly expanded = new Set<string>()
  private readonly queue: Defined[] = []
  private readonly closed: Defined[] = []
  private scope: Scope = new Map()

  constructor(private readonly named: number) {}

  type(shape: Shape, hint: string): string {
    switch (shape.kind) {
      case 'word':
        return shape.word
      case 'literal':
        return shape.value
      case 'again':
        return this.scope.get(shape.name) ?? shape.name
      case 'array': {
        const of = this.type(shape.of, singular(hint))
        return shape.of.kind === 'union' ? `(${of})[]` : `${of}[]`
      }
      case 'tuple':
        return `[${shape.items.map((item) => this.type(item, hint)).join(', ')}]`
      case 'dictionary':
        return `Record<string, ${this.type(shape.of, singular(hint))}>`
      case 'union':
        return this.union(shape.members, hint)
      case 'record':
        return this.record(shape, hint)
    }
  }

  private union(members: readonly Shape[], hint: string): string {
    const literals = members.filter((member) => member.kind === 'literal')
    const records = members.filter((member) => member.kind === 'record')
    let shownLiterals = 0
    let shownRecords = 0
    const shown = members.flatMap((member) => {
      if (member.kind === 'literal') return ++shownLiterals > LITERALS_SHOWN ? [] : [member.value]
      if (member.kind === 'record') return ++shownRecords > RECORDS_IN_UNION ? [] : [this.type(member, hint)]
      return [this.type(member, hint)]
    })
    const moreValues = literals.length - LITERALS_SHOWN
    const moreShapes = records.length - RECORDS_IN_UNION
    return [...shown, ...(moreValues > 0 ? [`(${moreValues} more values)`] : []), ...(moreShapes > 0 ? [`(${moreShapes} more shapes)`] : [])].join(' | ')
  }

  private record(shape: RecordShape, hint: string): string {
    if (shape.fields.length === 0) return '{}'
    const [first] = shape.fields
    if (!shape.name && shape.fields.length === 1 && first?.name === 'result') return `{ ${this.field(first)} }`
    const simple = shape.fields.every((field) => field.shape.kind === 'word' || field.shape.kind === 'literal')
    if (simple && !shape.name) {
      const inline = `{ ${shape.fields.map((field) => this.field(field)).join('; ')} }`
      if (inline.length <= INLINE_CHARS) return inline
    }
    const given = shape.name ?? (singular(hint) || 'Row')
    const base = given === 'Result' || given === 'Answer' ? 'Row' : given
    const body = JSON.stringify(shape.fields)
    let name = base
    for (let at = 2; this.names.has(name) && this.names.get(name) !== body; at += 1) name = `${base}${at}`
    if (!this.names.has(name)) {
      const scope = shape.name ? new Map([...this.scope, [shape.name, name]]) : this.scope
      const open = this.names.size < this.named
      this.names.set(name, body)
      if (open) this.expanded.add(name)
      ;(open ? this.queue : this.closed).push({ name, record: shape, scope })
    }
    return this.expanded.has(name) ? name : `${name} {…}`
  }

  field({ name, optional, shape }: Field): string {
    const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)
    const value = shape.kind === 'union' && optional ? this.union(shape.members, name) : this.type(shape, name)
    return `${key}${optional ? '?' : ''}: ${value}`
  }

  block(head: string, fields: readonly Field[]): string {
    const shown = fields.slice(0, FIELDS_SHOWN).map((field) => this.field(field))
    const rest = fields.slice(FIELDS_SHOWN).map((field) => field.name)
    const parts = [...shown, ...(rest.length > 0 ? [`also ${rest.join(', ')}`] : [])]
    const one = `${head}{ ${parts.join('; ')} }`
    if (one.length <= LINE_CHARS) return one
    const lines: string[] = ['']
    for (const part of parts) {
      const last = lines[lines.length - 1] as string
      if (last !== '' && last.length + part.length + 2 > LINE_CHARS) lines.push(`${part};`)
      else lines[lines.length - 1] = last === '' ? `${part};` : `${last} ${part};`
    }
    return `${head}{\n${lines.map((line) => `  ${line}`).join('\n')}\n}`
  }

  private define({ name, record, scope }: Defined): string {
    this.scope = scope
    return this.block(`${name} = `, record.fields)
  }

  definitions(): string[] {
    const out: string[] = []
    for (let next = this.queue.shift(); next; next = this.queue.shift()) out.push(this.define(next))
    return out
  }

  openable(): [string, string][] {
    const out: [string, string][] = []
    for (let next = this.closed.shift(); next; next = this.closed.shift()) out.push([next.name, this.define(next)])
    return out
  }
}

const passesThrough = (shape: Shape): boolean => shape.kind === 'record' || shape.kind === 'dictionary' || shape.kind === 'again' || isWord(shape, 'unknown')

/** As the door decides it for each value: an object as it is, another under `result`, no body as `{ result: null }`. */
export function asScriptSees(shape: Shape): Shape {
  const members = shape.kind === 'union' ? shape.members : [shape]
  const objects = members.filter(passesThrough)
  const others = members.filter((member) => !passesThrough(member)).map((member): Shape => (isWord(member, 'nothing') ? { kind: 'word', word: 'null' } : member))
  const wrapped: Shape[] = others.length > 0 ? [{ kind: 'record', name: null, fields: [{ name: 'result', optional: false, shape: unionOf(others) }] }] : []
  return unionOf([...wrapped, ...objects])
}

export interface PrintedShape {
  readonly answer: string
  readonly openable: Readonly<Record<string, string>>
}

function printed(shape: Shape, named: number): PrintedShape {
  const printer = new Printer(named)
  const seen = asScriptSees(shape)
  const top = seen.kind === 'record' && seen.fields.length > 0 ? printer.block('', seen.fields) : printer.type(seen, 'Answer')
  const answer = [top, ...printer.definitions()].join('\n')
  return { answer, openable: Object.fromEntries(printer.openable().sort(([a], [b]) => (a < b ? -1 : 1))) }
}

export function printShape(shape: Shape): PrintedShape {
  for (let named = NAMED_RECORDS; named > 0; named -= 1) {
    const text = printed(shape, named)
    if (text.answer.length <= TOTAL_CHARS) return text
  }
  return printed(shape, 0)
}
