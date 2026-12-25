import type { Field, Shape } from './answer-types'

const LITERALS_SHOWN = 6
const RECORDS_IN_UNION = 3
const NAMED_RECORDS = 8
const FIELDS_SHOWN = 40
const INLINE_CHARS = 60
const LINE_CHARS = 110
const TOTAL_CHARS = 2_600

type RecordShape = Extract<Shape, { kind: 'record' }>

const isWord = (shape: Shape, of: string): boolean => shape.kind === 'word' && shape.word === of

function singular(field: string): string {
  const name = `${field.charAt(0).toUpperCase()}${field.slice(1)}`
  if (/ies$/.test(name)) return `${name.slice(0, -3)}y`
  return /[^s]s$/.test(name) ? name.slice(0, -1) : name
}

class Printer {
  private readonly names = new Map<string, string>()
  private readonly queue: { name: string; record: RecordShape }[] = []

  constructor(private readonly named: number) {}

  type(shape: Shape, hint: string): string {
    switch (shape.kind) {
      case 'word':
        return shape.word
      case 'literal':
        return shape.value
      case 'again':
        return shape.name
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
    if (this.names.has(name)) return name
    if (this.names.size >= this.named) return `${name} {…}`
    this.names.set(name, body)
    this.queue.push({ name, record: shape })
    return name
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

  definitions(): string[] {
    const out: string[] = []
    for (let next = this.queue.shift(); next; next = this.queue.shift()) out.push(this.block(`${next.name} = `, next.record.fields))
    return out
  }
}

/** What a script-run call resolves to: the object the route answers, any other value under `result`. */
export function asScriptSees(shape: Shape): Shape {
  if (shape.kind === 'record' || shape.kind === 'dictionary' || isWord(shape, 'unknown')) return shape
  if (shape.kind === 'union' && shape.members.every((member) => member.kind === 'record' || member.kind === 'dictionary')) return shape
  return { kind: 'record', name: null, fields: isWord(shape, 'nothing') ? [] : [{ name: 'result', optional: false, shape }] }
}

function printed(shape: Shape, named: number): string {
  const printer = new Printer(named)
  const seen = asScriptSees(shape)
  const top = seen.kind === 'record' && seen.fields.length > 0 ? printer.block('', seen.fields) : printer.type(seen, 'Answer')
  return [top, ...printer.definitions()].join('\n')
}

export function printShape(shape: Shape): string {
  for (let named = NAMED_RECORDS; named > 0; named -= 1) {
    const text = printed(shape, named)
    if (text.length <= TOTAL_CHARS) return text
  }
  return printed(shape, 0)
}
