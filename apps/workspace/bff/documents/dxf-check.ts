export type DxfRefusal = 'not-the-declared-type' | 'malformed' | 'macro' | 'embedded-object' | 'external-relationship'

export class DxfRefusalError extends Error {
  constructor(
    readonly refusal: DxfRefusal,
    readonly detail: string,
  ) {
    super(`${refusal}: ${detail}`)
    this.name = 'DxfRefusalError'
  }
}

const REFUSED_RECORDS: Readonly<Record<string, DxfRefusal>> = {
  OLEFRAME: 'embedded-object',
  OLE2FRAME: 'embedded-object',
  VBA_PROJECT: 'macro',
  IMAGEDEF: 'external-relationship',
  PDFDEFINITION: 'external-relationship',
  DWFDEFINITION: 'external-relationship',
  DGNDEFINITION: 'external-relationship',
  POINTCLOUDDEF: 'external-relationship',
  POINTCLOUDDEFEX: 'external-relationship',
}

const RECORD = 0
const BLOCK_FLAGS = 70
const REFERENCES_ANOTHER_DRAWING = 4 | 8 | 16

export function checkDxf(bytes: Uint8Array): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new DxfRefusalError('not-the-declared-type', 'not a text DXF in UTF-8')
  }
  const lines = text.trimEnd().split(/\r?\n/)
  let record: string | null = null
  for (let index = 0; index < lines.length; index += 2) {
    const [code, value] = [lines[index].trim(), lines[index + 1]?.trim()]
    if (!/^-?\d+$/.test(code)) {
      throw new DxfRefusalError(record === null ? 'not-the-declared-type' : 'malformed', `line ${index + 1} is no group code`)
    }
    if (value === undefined) throw new DxfRefusalError('malformed', 'a group code without a value')
    if (Number(code) === RECORD) {
      if (record === null && value !== 'SECTION') throw new DxfRefusalError('not-the-declared-type', 'no SECTION at the start')
      record = value.toUpperCase()
      const refusal = REFUSED_RECORDS[record]
      if (refusal) throw new DxfRefusalError(refusal, record)
    } else if (record === 'BLOCK' && Number(code) === BLOCK_FLAGS && Number(value) & REFERENCES_ANOTHER_DRAWING) {
      throw new DxfRefusalError('external-relationship', 'a block that is another drawing')
    }
  }
  if (record === null) throw new DxfRefusalError('not-the-declared-type', 'no SECTION at the start')
  if (record !== 'EOF') throw new DxfRefusalError('malformed', 'no EOF at the end')
  return text
}
