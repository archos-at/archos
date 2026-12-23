const QUOTE = '"'

export function readCommaSeparated(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (row.some((value) => value !== '')) rows.push(row)
    row = []
  }
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at] as string
    if (quoted) {
      if (char !== QUOTE) cell += char
      else if (source[at + 1] === QUOTE) {
        cell += QUOTE
        at += 1
      } else quoted = false
    } else if (char === QUOTE && cell === '') quoted = true
    else if (char === ',') endCell()
    else if (char === '\n') endRow()
    else cell += char
  }
  if (cell !== '' || row.length > 0) endRow()
  return rows
}
