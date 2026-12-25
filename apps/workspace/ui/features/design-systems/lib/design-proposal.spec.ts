import { describe, expect, it } from 'vitest'
import standard from '@/shared/document-design/default/design.json'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { changesBetween, newestFileTitle } from './design-proposal'
import { chooseTypeface, letteringsFor } from './typeface-choice'
import { holdsNewestFile } from './last-file-draft'

const base = standard as unknown as DesignJson
const edited = (edit: (design: DesignJson) => void): DesignJson => {
  const design = structuredClone(base)
  edit(design)
  return design
}
const faces = (design: DesignJson) => design.type as Record<string, FaceSlot>

describe('what a draft changes', () => {
  it.each<[string, (design: DesignJson) => void]>([
    ['quietText', (design) => void ((design.color.faint as ColorSlot).value = '#555555')],
    ['tints', (design) => void ((design.color.band as ColorSlot).value = '#eeeeee')],
    ['mono', (design) => void (faces(design).mono.family = 'Courier')],
    ['weights', (design) => void (faces(design).body.weight = 700)],
    ['sizes', (design) => void ((design.type.print as Record<string, { size: number }>).title.size = 40)],
    ['page', (design) => void ((design.page as { size: string }).size = 'A3')],
    ['slideMargins', (design) => void (design.slide = { margin: { top: 12, side: 20, bottom: 12 }, gap: 6 })],
    ['logo', (design) => void (design.assets.logo = 'assets/new.svg')],
    ['letterhead', (design) => void (design.assets.letterhead = 'assets/letterhead.svg')],
    ['templates', (design) => void (design.templates.docx = 'templates/own.dotx')],
    ['fontFiles', (design) => void (faces(design).body.files['700'] = 'fonts/other.ttf')],
    ['licences', (design) => void (faces(design).body.licence.embed = !faces(design).body.licence.embed)],
    ['purposes', (design) => void ((design.color.accent as ColorSlot).usage = 'Key figures.')],
    ['purposes', (design) => void ((design.color.series as ColorSlot[])[1].usage = 'New work.')],
    ['purposes', (design) => void (faces(design).mono.usage = 'Room numbers.')],
    ['details', (design) => void (design.somethingNew = 1)],
  ])('names %s when only that moves', (part, edit) => {
    expect(changesBetween(base, edited(edit))).toEqual({ shown: [], also: [part] })
  })

  it('names each choice of the design language that moves, and none for a look that only states the house’s', () => {
    const house = { titles: 'quiet', accent: 'findings', tables: 'lines', corners: 'square' }
    expect(changesBetween(base, edited((design) => void (design.language = house)))).toEqual({ shown: [], also: [] })
    expect(changesBetween(base, edited((design) => void (design.language = { ...house, tables: 'grid' }))).shown).toEqual([
      { kind: 'language', axis: 'tables', after: 'grid' },
    ])
  })

  it('names no purpose that only follows from the design language or comes with new series colours', () => {
    const language = { titles: 'quiet', accent: 'figures', tables: 'lines', corners: 'square' }
    const figures = edited((design) => {
      design.language = language
      ;(design.color.accent as ColorSlot).usage = 'Key figures, and nothing else.'
    })
    expect(changesBetween(base, figures)).toEqual({ shown: [{ kind: 'language', axis: 'accent', after: 'figures' }], also: [] })

    const series = edited((design) => void (design.color.series = [{ value: '#112233', usage: 'Series 1.' }, { value: '#445566', usage: 'Series 2.' }]))
    expect(changesBetween(base, series).also).toEqual([])
  })

  it('is empty for the same look with its keys in another order', () => {
    const reordered = Object.fromEntries(Object.entries(structuredClone(base)).reverse()) as DesignJson
    expect(changesBetween(base, reordered)).toEqual({ shown: [], also: [] })
  })
})

it('a picked typeface sets titles and text, with the weight its titles are drawn in', () => {
  const design = structuredClone(base)
  chooseTypeface(design, 'Source Serif 4', structuredClone(design))
  expect([faces(design).heading, faces(design).body].map(({ family, weight }) => [family, weight])).toEqual([
    ['Source Serif 4', 400],
    ['Source Serif 4', 400],
  ])
  expect(changesBetween(base, design).shown).toEqual([{ kind: 'typeface', before: 'General Sans', after: 'Source Serif 4' }])
  expect(letteringsFor(base, base)[0]).toBe('General Sans')
})

it('the offer belongs under the newest file alone, and goes once a look was drafted', () => {
  const file = (path: string, title = 'x') => ({ type: 'document_draft', path, title }) as never
  const look = { type: 'operation_proposal', operation: 'design-system-change', input: { act: 'create' } } as never
  const messages = [{ id: 'a', cards: [file('/1.docx', 'First')] }, { id: 'b', cards: [file('/2.pdf', 'Second'), file('/note.md', 'Note')] }]
  expect(newestFileTitle(messages)).toBe('Second')
  expect(holdsNewestFile(messages.slice(0, 1), 'a', '/1.docx')).toBe(true)
  expect(holdsNewestFile(messages, 'a', '/1.docx')).toBe(false)
  expect(holdsNewestFile([...messages.slice(0, 1), { id: 'c', cards: [look] }], 'a', '/1.docx')).toBe(false)
})
