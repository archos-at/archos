import { render } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownRenderer } from './MarkdownRenderer'
import { unbrokenWordsOf } from './table-renderers'

const HEAD = ['| Variante | Fläche | Bewertung |', '|---|---|---|']
const FIRST = '| A | 120 m² | gut |'
const LONG = '| B | 95 m² | Die Abstandsfläche reicht nur mit einer Ausnahme nach § 6 Abs. 2, die zu beantragen wäre |'

const WIDTHS: Record<string, number> = { TABLE: 600, TH: 200 }

let spy: ReturnType<typeof vi.spyOn> | undefined

beforeEach(() => {
  spy = vi
    .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
    .mockImplementation(function (this: HTMLElement) {
      return WIDTHS[this.tagName] ?? 0
    })
})

afterEach(() => spy?.mockRestore())

const columnsOf = (container: HTMLElement) =>
  [...container.querySelectorAll('table > colgroup > col')].map((col) => (col as HTMLElement).style.width)

const styledWith = (custom: Record<string, string>) =>
  vi
    .spyOn(window, 'getComputedStyle')
    .mockImplementation(() => ({ display: 'table', getPropertyValue: (name: string) => custom[name] ?? '' }) as unknown as CSSStyleDeclaration)

describe('a table that streams in', () => {
  it('holds the columns its header and first row laid out, so later rows cannot reflow them', () => {
    const { container, rerender } = render(<MarkdownRenderer content={[...HEAD, FIRST].join('\n')} isStreaming />)
    const table = container.querySelector('table')!
    expect(table.dataset.columns).toBe('held')
    expect(table.style.tableLayout).toBe('fixed')
    expect(table.className).toContain('[&_td]:align-top')
    const held = columnsOf(container)
    expect(held).toHaveLength(3)
    expect(Number.parseFloat(held[0]!)).toBeCloseTo(100 / 3)

    WIDTHS.TH = 80
    rerender(<MarkdownRenderer content={[...HEAD, FIRST, LONG].join('\n')} isStreaming />)
    expect(columnsOf(container)).toEqual(held)

    rerender(<MarkdownRenderer content={[...HEAD, FIRST, LONG].join('\n')} />)
    expect(columnsOf(container)).toEqual(held)
    WIDTHS.TH = 200
  })

  it('keeps the stacking its first rows decided when a later row brings a sentence', () => {
    const TWO = ['| Variante | Bewertung |', '|---|---|', '| A | gut |']
    const SENTENCE =
      '| B | Die Abstandsfläche reicht nur mit einer Ausnahme nach § 6 Abs. 2, die beim Bauamt zu beantragen wäre und deren Ausgang offen ist, solange die Nachbarn nicht zugestimmt haben |'
    const { container, rerender } = render(<MarkdownRenderer content={TWO.join('\n')} isStreaming />)
    expect(container.querySelector('table')!.dataset.stack).toBeUndefined()

    rerender(<MarkdownRenderer content={[...TWO, SENTENCE].join('\n')} isStreaming />)
    expect(container.querySelector('table')!.dataset.stack).toBeUndefined()
    rerender(<MarkdownRenderer content={[...TWO, SENTENCE].join('\n')} />)
    expect(container.querySelector('table')!.dataset.stack).toBeUndefined()

    const opened = render(<MarkdownRenderer content={[...TWO, SENTENCE].join('\n')} />)
    expect(opened.container.querySelector('table')!.dataset.stack).toBe('always')
  })

  it('on a phone never holds the columns, since a width taken from the first rows breaks a longer word below them', () => {
    const style = styledWith({ '--column-widths': 'by-content' })
    const { container, rerender } = render(<MarkdownRenderer content={[...HEAD, FIRST].join('\n')} isStreaming />)
    rerender(<MarkdownRenderer content={[...HEAD, FIRST, LONG].join('\n')} isStreaming />)
    expect(columnsOf(container)).toEqual([])
    rerender(<MarkdownRenderer content={[...HEAD, FIRST, LONG].join('\n')} />)
    expect(columnsOf(container)).toEqual([])
    style.mockRestore()
  })

  it('becomes a list where the stylesheet asks for one and its columns need more room than there is', () => {
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(256)
    const stackOf = (wanted: Record<string, string>) => {
      const style = styledWith({ '--column-widths': 'by-content', ...wanted })
      const { container } = render(<MarkdownRenderer content={[...HEAD, FIRST].join('\n')} />)
      style.mockRestore()
      return container.querySelector('table')!.dataset.stack
    }
    expect(stackOf({ '--when-cut': 'list' })).toBe('phone')
    expect(stackOf({})).toBeUndefined()
    room.mockReturnValue(600)
    expect(stackOf({ '--when-cut': 'list' })).toBeUndefined()
    room.mockRestore()
  })

  it('turns into a phone list as soon as its first row brings the sentences, and never at every width', () => {
    const sentences = Array(2).fill('Die Abstandsfläche reicht nur mit einer Ausnahme, die beim Bauamt zu beantragen wäre.')
    const { container, rerender } = render(<MarkdownRenderer content={HEAD.join('\n')} isStreaming />)
    expect(container.querySelector('table')!.dataset.stack).toBeUndefined()
    rerender(<MarkdownRenderer content={[...HEAD, `| A | ${sentences.join(' | ')} |`].join('\n')} isStreaming />)
    expect(container.querySelector('table')!.dataset.stack).toBe('phone')
    rerender(<MarkdownRenderer content={[...HEAD, `| A | ${sentences.join(' | ')} |`, `| B | ${sentences.join(' ')} | gut |`].join('\n')} />)
    expect(container.querySelector('table')!.dataset.stack).toBe('phone')
  })

  it('leaves a table the reader opened already written to the browser’s own layout', () => {
    const { container } = render(<MarkdownRenderer content={[...HEAD, FIRST, LONG].join('\n')} />)
    const table = container.querySelector('table')!
    expect(table.dataset.columns).toBeUndefined()
    expect(table.style.tableLayout).toBe('')
    expect(table.className).not.toContain('[&_td]:align-top')
    expect(columnsOf(container)).toEqual([])
  })
})

describe('a long word in a narrow column', () => {
  it('breaks where the language of the answer hyphenates it, in every cell, before any letter may break', () => {
    const steep = ['| Größe | Wert |', '|---|---|', '| Treppengesamthöhe | 4,20 m |'].join('\n')
    const { container } = render(
      <div lang="de">
        <MarkdownRenderer content={steep} />
      </div>
    )
    const table = container.querySelector('table')!
    expect(table.className).toContain('hyphens-auto')
    expect(table.className).toContain('[hyphenate-limit-chars:10_4_4]')
    expect(table.closest('[lang]')?.getAttribute('lang')).toBe('de')
  })
})

describe('a table cut into cards beside a drawing', () => {
  const WINDOWS = ['| Element | Bibliothekselement | Brüstungshöhe |', '|---|---|---|', '| Sonnensch_001 | Fensteröffnung DACH | 0,97 m |'].join('\n')

  it('gives the label column the room of its longest word, so no label breaks between two letters', () => {
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(256)
    const style = styledWith({ '--column-widths': 'by-content', '--when-cut': 'list' })
    const measured = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { width: (this.textContent ?? '').length * 6.5 } as DOMRect
      })
    const { container } = render(
      <div lang="de">
        <MarkdownRenderer content={WINDOWS} />
      </div>
    )
    const table = container.querySelector('table')!
    expect(table.dataset.stack).toBe('phone')
    expect(table.style.getPropertyValue('--label-fit')).toBe(`${Math.ceil('Bibliothekselement'.length * 6.5)}px`)
    expect(table.className).toContain('hyphens-auto')
    expect(container.querySelectorAll('tbody span')).toHaveLength(0)
    for (const mock of [room, style, measured]) mock.mockRestore()
  })

  it('wraps a label only between its words: at a space, and after a hyphen or a slash', () => {
    expect(unbrokenWordsOf(['Brüstungs-/Schwellenhöhe', 'F/T nominale Höhe'])).toEqual(['Brüstungs-', '/', 'Schwellenhöhe', 'F/', 'T', 'nominale', 'Höhe'])
  })
})
