import { render } from '@/test-utils'
import { describe, expect, it } from 'vitest'

import { holdHalfDirective, MarkdownRenderer } from './MarkdownRenderer'
import { splitMarkdownBlocks } from './markdown-blocks'

const ROWS = 25

const LONG_CHECK = [
  'Einleitung. '.repeat(120).trim(),
  '',
  ':::check',
  '| Anforderung | Ist | Soll | Stand |',
  '|---|---|---|---|',
  ...Array.from({ length: ROWS }, (_, i) => `| Kriterium ${i + 1} | ${50 + i} dB | ≥ 50 dB | erfüllt |`),
  '',
  ':::',
  '',
  'Schluss. '.repeat(160).trim(),
].join('\n')

describe('a long :::check', () => {
  it('is never cut by the block splitter', () => {
    const blocks = splitMarkdownBlocks(LONG_CHECK, 200)
    expect(blocks).not.toBeNull()
    const holding = blocks!.filter((block) => block.source.includes(':::check'))
    expect(holding).toHaveLength(1)
    expect(holding[0].source).toContain(`Kriterium ${ROWS} `)
  })

  it('loses no row at any streamed prefix, and never draws fewer rows than before', () => {
    const { container, rerender } = render(<MarkdownRenderer content="" isStreaming />)
    const lines = LONG_CHECK.split('\n')
    let previous = 0
    for (let end = 1; end <= lines.length; end++) {
      const prefix = lines.slice(0, end).join('\n')
      rerender(<MarkdownRenderer content={prefix} isStreaming />)
      const rows = container.querySelectorAll('tbody tr').length
      const written = lines.slice(0, end).filter((line) => /^\| Kriterium /.test(line)).length
      expect(rows).toBeGreaterThanOrEqual(previous)
      if (end > 5) expect(rows).toBe(written)
      previous = rows
    }
    rerender(<MarkdownRenderer content={LONG_CHECK} />)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(ROWS)
    expect(container.textContent).not.toContain(`${ROWS} of ${ROWS} met`)
    const { container: loaded } = render(<MarkdownRenderer content={LONG_CHECK} />)
    expect(loaded.textContent).toContain(`${ROWS} of ${ROWS} met`)
  })

  it('does not hold a half-written last row to its limit, nor tally, while it streams', () => {
    const table = [':::check', '| Anforderung | Ist | Soll | Stand |', '|---|---|---|---|', '| A | 57 dB | ≥ 55 dB | erfüllt |']
    const { container } = render(<MarkdownRenderer content={[...table, '| B | 38 m | ≤ 4'].join('\n')} isStreaming />)
    const rows = container.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).not.toContain('not met')
    expect(container.querySelector('[data-testid="status-tally"]')).toBeNull()
    expect(container.querySelector('[data-testid="status-tally-reserve"]')).not.toBeNull()
  })
})

describe('holdHalfDirective', () => {
  it('holds a fence line being typed, and an inline label not yet closed', () => {
    expect(holdHalfDirective('Text\n::')).toBe('Text\n')
    expect(holdHalfDirective('Text\n:::details[Was es br')).toBe('Text\n')
    expect(holdHalfDirective('Klasse :energy-class[A')).toBe('Klasse ')
    expect(holdHalfDirective('Text\n:::cases{by=escape_le')).toBe('Text\n')
    expect(holdHalfDirective('In :project[building_cl')).toBe('In ')
  })

  it('keeps a closer of an open block, a complete opener, and plain text', () => {
    expect(holdHalfDirective(':::check\n| a |\n:::')).toBe(':::check\n| a |\n:::')
    expect(holdHalfDirective('Text\n:::check')).toBe('Text\n:::check')
    expect(holdHalfDirective('Text\n:::cases{by=escape_level_m}')).toBe('Text\n:::cases{by=escape_level_m}')
    expect(holdHalfDirective('Um 10:30')).toBe('Um 10:30')
  })

  it('holds a page element being typed until it can be drawn', () => {
    for (const half of ['::p', '::page', '::page[Wandauf', '::page[Wandaufbau]', '::page[Wandaufbau]{href="/app/a', '::open-poi', '> ::file[Plan']) {
      expect(holdHalfDirective(`Text\n${half}`)).toBe('Text\n')
    }
    expect(holdHalfDirective('Mit :person[Anna')).toBe('Mit ')
    expect(holdHalfDirective('Mit :person[Anna]')).toBe('Mit ')
    expect(holdHalfDirective('Mit :person[Anna]{user="us')).toBe('Mit ')
  })

  it('keeps a whole page element, and what only begins like one', () => {
    for (const whole of ['::page[Wandaufbau]{href="/app/a"}', '::seite[x', 'std::page[x]', 'Mit :person[Anna]{user="u"}', 'Mit :person[Anna]{user="u"} und']) {
      expect(holdHalfDirective(`Text\n${whole}`)).toBe(`Text\n${whole}`)
    }
  })

  it('never shows the marks of a page element while it streams in', () => {
    const page = 'Mit :person[Anna]{user="user_01"}.\n\n:::callout{tone="tip"}\nLüften.\n:::\n\n::page[Wandaufbau]{href="/app/a?doc=b"}\n\n::contents\n\nEnde'
    const { container, rerender } = render(<MarkdownRenderer content="" isStreaming />)
    for (let end = page.indexOf('['); end <= page.length; end++) {
      rerender(<MarkdownRenderer content={page.slice(0, end)} isStreaming />)
      expect(container.textContent).not.toMatch(/user|href|tone|::|\[/)
    }
    expect(container.textContent?.replace(/\s+/g, ' ')).toBe('Mit @Anna. Lüften. Wandaufbau Ende')
  })
})
