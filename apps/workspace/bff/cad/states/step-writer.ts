import { notCarriedOption, type NotCarried } from '@/lib/bim/not-carried'
import { createHash } from 'node:crypto'

const IFC_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
const PLAIN = /^[\x20-\x7e]*$/

function encoded(char: string): string {
  if (PLAIN.test(char)) return char
  const units = Array.from({ length: char.length }, (_, at) => char.charCodeAt(at).toString(16).toUpperCase().padStart(4, '0'))
  return char.length === 1 ? `\\X2\\${units[0]}\\X0\\` : `\\X4\\${char.codePointAt(0)!.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`
}

export function text(value: string): string {
  const escaped = value.replaceAll('\\', '\\\\').replaceAll("'", "''")
  return `'${PLAIN.test(escaped) ? escaped : Array.from(escaped, encoded).join('')}'`
}

export function real(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError('A STEP file holds only finite numbers.')
  const written = String(value === 0 ? 0 : value)
  if (written.includes('e')) {
    const [mantissa, exponent] = written.split('e')
    return `${mantissa.includes('.') ? mantissa : `${mantissa}.`}E${exponent}`
  }
  return written.includes('.') ? written : `${written}.`
}

export const list = (items: readonly string[]): string => `(${items.join(',')})`
export const enumeration = (value: string): string => `.${value}.`

export function ifcIdOfGuid(guid: string): string {
  const number = BigInt(`0x${guid.replaceAll('-', '')}`)
  let id = ''
  for (let shift = BigInt(126); shift >= BigInt(0); shift -= BigInt(6)) id += IFC_ID_ALPHABET[Number((number >> shift) & BigInt(63))]
  return id
}

/** The same thing in the same model has the same id in every state, so that two states can be compared. */
export const ifcIdFor = (what: string): string => ifcIdOfGuid(createHash('sha256').update(what).digest('hex').slice(0, 32))

export class StepWriter {
  private readonly lines: string[] = []
  private readonly shared = new Map<string, string>()

  add(entity: string, ...args: readonly string[]): string {
    this.lines.push(`#${this.lines.length + 1}=${entity.toUpperCase()}(${args.join(',')});`)
    return `#${this.lines.length}`
  }

  once(entity: string, ...args: readonly string[]): string {
    const key = `${entity}(${args.join(',')})`
    const known = this.shared.get(key)
    if (known) return known
    const made = this.add(entity, ...args)
    this.shared.set(key, made)
    return made
  }

  file(header: { name: string; at: Date; by: string; notCarried: readonly NotCarried[] }): Uint8Array {
    const stamp = header.at.toISOString().slice(0, 19)
    return Buffer.from(
      [
        'ISO-10303-21;',
        'HEADER;',
        `FILE_DESCRIPTION((${['ViewDefinition [ReferenceView_V1.2]', notCarriedOption(header.notCarried)].map(text).join(',')}),'2;1');`,
        `FILE_NAME(${text(header.name)},'${stamp}',(''),(''),${text(header.by)},${text(header.by)},'');`,
        "FILE_SCHEMA(('IFC4'));",
        'ENDSEC;',
        'DATA;',
        ...this.lines,
        'ENDSEC;',
        'END-ISO-10303-21;',
        '',
      ].join('\n'),
      'latin1'
    )
  }
}
