import type { Pages } from './binary.ts'
import { readXml, relationsOf, relationsPath } from './xml.ts'
import type { Archive } from './zip.ts'

const BESIDE = new Set(['header', 'footer', 'footnotes', 'endnotes', 'comments'])

/** The text of one part. Pages are only told apart where Word itself noted where they broke. */
function textOf(xml: string): string[] {
  const noted = xml.includes('lastRenderedPageBreak')
  const pages: string[] = []
  let page = ''
  let wanted = false
  let repeated = 0
  let row = 0
  /** Within the list of tab stops, where a tab is a setting and no character. */
  let stops = false
  readXml(xml, {
    open(name, attribute) {
      if (name === 'Fallback') repeated += 1
      else if (repeated > 0) return
      else if (name === 't') wanted = true
      else if (name === 'tabs') stops = true
      else if (name === 'tab') page += stops ? '' : '\t'
      else if (name === 'cr' || (name === 'br' && attribute('type') !== 'page')) page += '\n'
      else if (name === 'noBreakHyphen') page += '-'
      else if (name === 'tr') row = 0
      else if (name === 'tc') {
        if (row++ > 0) page = `${page.replace(/\n$/, '')}\t`
      } else if (noted ? name === 'lastRenderedPageBreak' : name === 'br') {
        pages.push(page)
        page = ''
      }
    },
    close(name) {
      if (name === 'Fallback') repeated -= 1
      else if (repeated > 0) return
      else if (name === 't') wanted = false
      else if (name === 'tabs') stops = false
      else if (name === 'p') page += '\n'
      else if (name === 'tr') page = `${page.replace(/\n$/, '')}\n`
    },
    text(text) {
      if (wanted && repeated === 0) page += text
    },
  })
  return [...pages, page]
}

export async function readWord(archive: Archive): Promise<Pages> {
  const start = [...relationsOf(await archive.text('_rels/.rels'), '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'word/document.xml'
  const pages = textOf((await archive.text(start)) ?? '')
  const beside: string[] = []
  for (const { target, type } of relationsOf(await archive.text(relationsPath(start)), start).values()) {
    if (!BESIDE.has(type)) continue
    const text = textOf((await archive.text(target)) ?? '').join('\n').trim()
    if (text !== '' && !beside.includes(text)) beside.push(text)
  }
  if (beside.length > 0) pages[pages.length - 1] += `\n\n${beside.join('\n\n')}`
  const pictures = archive.names().some((name) => /\/(?:media|embeddings)\//.test(name))
  return pages.some((page) => page.trim() !== '') || !pictures ? pages : pages.map(() => null)
}
