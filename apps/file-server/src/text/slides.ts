import type { Pages } from './binary.ts'
import { readXml, relationsOf, relationsPath } from './xml.ts'
import type { Archive } from './zip.ts'

function textOf(xml: string): string {
  let text = ''
  let wanted = false
  let cell = 0
  readXml(xml, {
    open(name) {
      if (name === 't') wanted = true
      else if (name === 'br') text += '\n'
      else if (name === 'tr') cell = 0
      else if (name === 'tc' && cell++ > 0) text = `${text.replace(/\n$/, '')}\t`
    },
    close(name) {
      if (name === 't') wanted = false
      else if (name === 'p') text += '\n'
    },
    text(part) {
      if (wanted) text += part
    },
  })
  return text.trim()
}

/** A page for every slide, with its notes below it. */
export async function readSlides(archive: Archive): Promise<Pages> {
  const show = [...relationsOf(await archive.text('_rels/.rels'), '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'ppt/presentation.xml'
  const relations = relationsOf(await archive.text(relationsPath(show)), show)
  const slides: string[] = []
  readXml((await archive.text(show)) ?? '', {
    open(name, attribute) {
      if (name === 'sldId') slides.push(relations.get(attribute('r:id') ?? '')?.target ?? '')
    },
  })
  const pages: Pages = []
  for (const slide of slides) {
    const xml = (await archive.text(slide)) ?? ''
    const beside = relationsOf(await archive.text(relationsPath(slide)), slide)
    const notes = [...beside.values()].find(({ type }) => type === 'notesSlide')?.target
    const text = [textOf(xml), notes ? textOf((await archive.text(notes)) ?? '').replace(/^\d+$/gm, '').trim() : ''].filter(Boolean).join('\n\n')
    pages.push(text === '' && /<(?:p:pic|p:graphicFrame|p:oleObj)\b/.test(xml) ? null : text)
  }
  return pages
}
