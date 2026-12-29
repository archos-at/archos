import type { Pages } from './binary.ts'
import { RowText } from './excel.ts'
import { readXml } from './xml.ts'
import type { Archive } from './zip.ts'

/** LibreOffice's text, table and slides: one content part for all three. */
export async function readOpenDocument(archive: Archive): Promise<Pages> {
  const kind = (await archive.text('mimetype')) ?? ''
  const tables = kind.includes('spreadsheet')
  const slides = kind.includes('presentation')
  const pages: Pages = []
  const row = new RowText()
  let page = ''
  let cell = ''
  let inCell = 0
  let column = 0
  let repeat = 1
  let paragraphs = 0
  const write = (text: string): void => {
    if (tables && inCell > 0) cell += text
    else page += text
  }
  readXml((await archive.text('content.xml')) ?? '', {
    open(name, attribute) {
      if (name === 'p' || name === 'h') paragraphs += 1
      else if (name === 'tab') write('\t')
      else if (name === 's') write(' '.repeat(Math.min(200, Number(attribute('c') ?? 1))))
      else if (name === 'line-break') write('\n')
      else if (tables && name === 'table') page = `${attribute('name') ?? ''}\n`
      else if (name === 'table-row') column = 0
      else if (name === 'table-cell' || name === 'covered-table-cell') {
        inCell += 1
        repeat = Number(attribute('number-columns-repeated') ?? 1)
        cell = ''
        if (!tables && column++ > 0) page = `${page.replace(/\n$/, '')}\t`
      }
    },
    close(name) {
      if (name === 'p' || name === 'h') {
        paragraphs -= 1
        write('\n')
      } else if (name === 'table-cell' || name === 'covered-table-cell') {
        inCell -= 1
        if (!tables) return
        row.put(column, cell.trim())
        column += repeat
      } else if (name === 'table-row') page = tables ? `${page}${row.take()}\n` : `${page.replace(/\n$/, '')}\n`
      else if ((tables && name === 'table') || (slides && name === 'page')) {
        pages.push(tables && page.trim() === page.split('\n', 1)[0] ? '' : page)
        page = ''
      }
    },
    text(text) {
      if (paragraphs > 0) write(text)
    },
  })
  if (page.trim() !== '' || pages.length === 0) pages.push(page)
  const pictures = archive.names().some((name) => name.startsWith('Pictures/'))
  return pages.some((text) => text?.trim()) || !pictures ? pages : pages.map(() => null)
}
