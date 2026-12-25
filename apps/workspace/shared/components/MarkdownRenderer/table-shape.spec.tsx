import { render, screen } from '@/test-utils'
import { describe, expect, it } from 'vitest'

import type { Element, Root } from 'hast'

import { MarkdownRenderer } from './MarkdownRenderer'
import { parseTally, rehypeTableShape } from './table-shape'

const CHECK = [
  '| Kriterium | Konzept | Status | Fundstelle |',
  '|---|---|---|---|',
  '| Stützen | R 90 | erfüllt | [1] |',
  '| Kellerdecke | R 90 | teilweise | [1] |',
  '| Trennwände | REI 60 | nicht erfüllt | [1] |',
  '| Dachdecke | — | erfüllt | [1] |',
].join('\n')

describe('an answer table', () => {
  it('tallies a Status column above the rows', () => {
    render(<MarkdownRenderer content={CHECK} />)
    expect(screen.getByTestId('status-tally').textContent).toContain('2 erfüllt')
    expect(screen.getByTestId('status-tally').textContent).toContain('1 nicht erfüllt')
  })

  it('lifts a Fundstelle every row shares into one caption', () => {
    const { container } = render(<MarkdownRenderer content={CHECK} />)
    expect(container.querySelectorAll('th')).toHaveLength(3)
    expect(container.querySelector('caption')?.textContent).toMatch(
      /Fundstelle.*\[1\]|Fundstelle.*1/
    )
  })

  it('keeps a Fundstelle column whose rows differ', () => {
    const mixed = CHECK.replace(
      '| Dachdecke | — | erfüllt | [1] |',
      '| Dachdecke | — | erfüllt | [2] |'
    )
    const { container } = render(<MarkdownRenderer content={mixed} />)
    expect(container.querySelectorAll('th')).toHaveLength(4)
    expect(container.querySelector('caption')).toBeNull()
  })

  it('reads a tally back, words with spaces included', () => {
    expect(parseTally('erfüllt:2,nicht erfüllt:1')).toEqual([
      ['erfüllt', 2],
      ['nicht erfüllt', 1],
    ])
    expect(parseTally(undefined)).toEqual([])
  })
})

describe('how a table stands on a phone', () => {
  const SENTENCE = 'Die Fläche eines Brandabschnitts darf in oberirdischen Geschoßen 1.200 m² nicht überschreiten.'
  const PROSE = `${SENTENCE} ${SENTENCE}`
  const tableOf = (content: string) => render(<MarkdownRenderer content={content} />).container.querySelector('table')!
  const widthsOf = (table: HTMLElement) =>
    [...table.querySelectorAll('tbody tr:first-child td')].map((cell) => cell.getAttribute('data-width'))

  it('stays a table however many columns of values it has', () => {
    const table = tableOf(
      [
        '| Tür | Geschoß | Breite | Höhe | Schallschutz | Anschlag |',
        '|---|---|---|---|---|---|',
        '| T 0.01 | EG | 1,00 m | 2,10 m | 42 dB | links |',
      ].join('\n')
    )
    expect(table).not.toHaveAttribute('data-stack')
    expect(widthsOf(table)).toEqual(Array(6).fill('value'))
  })

  it('stays a table with sentences in one column, which gets the room to read them', () => {
    const table = tableOf(`| Thema | Klasse | Anmerkung |\n|---|---|---|\n| Brandabschnitte | GK 5 | ${SENTENCE} |`)
    expect(table).not.toHaveAttribute('data-stack')
    expect(widthsOf(table)).toEqual(['text', 'value', 'sentence'])
  })

  it('becomes a list on a phone when several columns hold sentences', () => {
    expect(tableOf(`| Thema | Regel | Folge |\n|---|---|---|\n| Abschnitt | ${SENTENCE} | ${SENTENCE} |`)).toHaveAttribute(
      'data-stack',
      'phone'
    )
  })

  it('is a list at every width when a cell holds a paragraph', () => {
    expect(tableOf(`| Thema | Regel |\n|---|---|\n| Abschnitt | ${PROSE} |`)).toHaveAttribute('data-stack', 'always')
  })

  it('counts what a cell says, not the citations behind it', () => {
    const table = tableOf('| Bauteil | Klasse |\n|---|---|\n| Wand | REI 90 [1] [2] [3] |')
    expect(widthsOf(table)).toEqual(['value', 'value'])
  })

  it('leaves a status the room for its chip', () => {
    expect(widthsOf(tableOf(CHECK))).toEqual(['text', 'value', 'status'])
  })

  it('makes a list of what is still to do', () => {
    expect(
      tableOf(':::actions\n| Wer | Was | bis |\n|---|---|---|\n| Planer | Konzept nachreichen | Einreichung |\n:::')
    ).toHaveAttribute('data-stack', 'phone')
  })
})

describe('what live answers wrote into their tables', () => {
  it('drops the trailing citation a row’s Fundstelle already carries', () => {
    const table = [
      '| Teil | Geltungsbereich | Fundstelle |',
      '|---|---|---|',
      '| RL 2 | Gebäude allgemein [1] | [1] |',
      '| RL 2.1 | Betriebsbauten [2] | [2] |',
    ].join('\n')
    const { container } = render(<MarkdownRenderer content={table} />)
    const cells = [...container.querySelectorAll('tbody td')].map((td) => td.textContent)
    expect(cells).toEqual(['RL 2', 'Gebäude allgemein', '[1]', 'RL 2.1', 'Betriebsbauten', '[2]'])
  })

  it('keeps a citation the Fundstelle does not carry', () => {
    const table =
      '| Teil | Gilt für | Fundstelle |\n|---|---|---|\n| a | x [3] | [1] |\n| b | y | [2] |'
    const { container } = render(<MarkdownRenderer content={table} />)
    expect(container.querySelector('tbody td:nth-child(2)')?.textContent).toBe('x [3]')
  })
})

describe('a tally', () => {
  it('counts a status cell that also repeats its row’s citation', () => {
    const table = [
      '| Kriterium | Status | Fundstelle |',
      '|---|---|---|',
      '| a | erfüllt [2] | [2] |',
      '| b | erfüllt [3] | [3] |',
      '| c | offen [2] | [2] |',
    ].join('\n')
    render(<MarkdownRenderer content={table} />)
    expect(screen.getByTestId('status-tally').textContent).toContain('2 erfüllt')
    expect(screen.getByTestId('status-tally').textContent).toContain('1 offen')
  })

  it('counts one outcome however it is capitalised, in its first spelling', () => {
    const table = [
      '| K | Status |',
      '|---|---|',
      '| a | Erfüllt |',
      '| b | erfüllt |',
      '| c | ERFÜLLT |',
    ].join('\n')
    render(<MarkdownRenderer content={table} />)
    const tally = screen.getByTestId('status-tally').textContent ?? ''
    expect(tally).toContain('3 Erfüllt')
    expect(tally).not.toMatch(/1 (erfüllt|ERFÜLLT)/)
  })
})

describe('a repeated citation', () => {
  it('stays where it is all a cell says, rather than leave the cell blank', () => {
    const table = [
      '| Teil | Beleg | Fundstelle |',
      '|---|---|---|',
      '| RL 2 | [1] | [1] |',
      '| RL 3 | Text [2] | [2] |',
    ].join('\n')
    const { container } = render(<MarkdownRenderer content={table} />)
    const cells = [...container.querySelectorAll('tbody td:nth-child(2)')].map(
      (td) => td.textContent
    )
    expect(cells).toEqual(['[1]', 'Text'])
  })
})

describe('shaping a long table', () => {
  it('finishes 200,000 rows, which only a linear pass does: every token of a streamed answer shapes it again', () => {
    const row = (i: number) =>
      ({
        type: 'element',
        tagName: 'tr',
        properties: {},
        children: [cell(`Zeile ${i}`), cell('erfüllt'), cell('[1]')],
      }) as Element
    const table = (rows: number): Root => ({
      type: 'root',
      children: [
        {
          type: 'element',
          tagName: 'table',
          properties: {},
          children: [
            {
              type: 'element',
              tagName: 'thead',
              properties: {},
              children: [
                {
                  type: 'element',
                  tagName: 'tr',
                  properties: {},
                  children: [cell('Teil'), cell('Status'), cell('Fundstelle')],
                },
              ],
            },
            {
              type: 'element',
              tagName: 'tbody',
              properties: {},
              children: Array.from({ length: rows }, (_, i) => row(i)),
            },
          ],
        },
      ],
    })
    const tree = table(200_000)
    rehypeTableShape()(tree)
    expect(tree.children).toHaveLength(1)
  })

  it.each([
    ['a long run of spaces', (n: number) => `${' '.repeat(n)}x`],
    ['a long run of citations', (n: number) => `${'[1] '.repeat(n / 4)}x`],
  ])('finishes half a million characters in a cell, which only a linear pass does: %s before the last word', (_, text) => {
    const table = (chars: number): Root => ({
      type: 'root',
      children: [
        {
          type: 'element',
          tagName: 'table',
          properties: {},
          children: [
            {
              type: 'element',
              tagName: 'thead',
              properties: {},
              children: [{ type: 'element', tagName: 'tr', properties: {}, children: [cell('Teil'), cell('Beleg'), cell('Fundstelle')] }],
            },
            {
              type: 'element',
              tagName: 'tbody',
              properties: {},
              children: [0, 1].map(
                (i): Element => ({ type: 'element', tagName: 'tr', properties: {}, children: [cell(`Zeile ${i}`), cell(text(chars)), cell('[1]')] })
              ),
            },
          ],
        },
      ],
    })
    const tree = table(500_000)
    rehypeTableShape()(tree)
    expect(tree.children).toHaveLength(1)
  })
})

function cell(text: string): Element {
  return {
    type: 'element',
    tagName: 'td',
    properties: {},
    children: [{ type: 'text', value: text }],
  }
}

describe('a table still arriving', () => {
  const ARRIVING = `${CHECK}\n| Stiege | R 30 |`

  it('draws no tally while it streams, but holds the tally’s line', () => {
    render(<MarkdownRenderer content={ARRIVING} isStreaming />)
    expect(screen.queryByTestId('status-tally')).toBeNull()
    expect(screen.getByTestId('status-tally-reserve')).toBeInTheDocument()
  })

  it('lifts no column while it streams: the next row could cite something else', () => {
    const { container } = render(<MarkdownRenderer content={ARRIVING} isStreaming />)
    expect(container.querySelector('caption')).toBeNull()
    expect(container.querySelectorAll('th')).toHaveLength(4)
  })

  it('holds the tally’s line from the header on, before the first row', () => {
    const head = CHECK.split('\n').slice(0, 2).join('\n')
    render(<MarkdownRenderer content={head} isStreaming />)
    expect(screen.getByTestId('status-tally-reserve')).toBeInTheDocument()
  })

  describe('closing with no tally after all', () => {
    const SHORT = CHECK.split('\n').slice(0, 4).join('\n')

    it('keeps the held line where the table streamed', () => {
      const { rerender } = render(<MarkdownRenderer content={`${SHORT}\n| Stiege | R 30 |`} isStreaming />)
      expect(screen.getByTestId('status-tally-reserve')).toBeInTheDocument()

      rerender(<MarkdownRenderer content={SHORT} />)
      expect(screen.queryByTestId('status-tally')).toBeNull()
      expect(screen.getByTestId('status-tally-reserve')).toBeInTheDocument()
    })

    it('draws no empty line for the same table loaded finished', () => {
      render(<MarkdownRenderer content={SHORT} />)
      expect(screen.queryByTestId('status-tally-reserve')).toBeNull()
    })

    it('holds no line once a written row says no status word', () => {
      const plain = `${SHORT}\n| Stiege | R 30 | siehe Plan | [1] |\n| Dach |`
      render(<MarkdownRenderer content={plain} isStreaming />)
      expect(screen.queryByTestId('status-tally-reserve')).toBeNull()
    })
  })
})
