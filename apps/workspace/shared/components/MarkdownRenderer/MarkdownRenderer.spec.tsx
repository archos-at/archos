import { render, screen, fireEvent } from '@/test-utils'
import { describe, test, expect, vi } from 'vitest'
import { MarkdownRenderer, stabilizeStreamingMarkdown } from './MarkdownRenderer'
import { InternalLinkProvider } from './internal-link-context'
import { I18nProvider } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'

describe('MarkdownRenderer', () => {
  test('shows the lines of a cell as lines and no tag', () => {
    render(<MarkdownRenderer content={'| Raum |\n| - |\n| Aula<br>Nord `<br>` |'} />)
    const cell = screen.getByRole('cell')
    expect(cell).toHaveTextContent('Aula Nord <br>')
    expect(cell.querySelectorAll('br')).toHaveLength(1)
  })

  describe('headings', () => {
    test('headings have slugified id attributes for anchor navigation', () => {
      render(<MarkdownRenderer content={`# Introduction\n\n## Key Findings\n\n### Next Steps`} />)

      expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('id', 'introduction')
      expect(screen.getByRole('heading', { level: 2 })).toHaveAttribute('id', 'key-findings')
      expect(screen.getByRole('heading', { level: 3 })).toHaveAttribute('id', 'next-steps')
    })

    test('a repeated heading gets an id of its own', () => {
      const { container } = render(
        <MarkdownRenderer content={'## Bewertung\n\nText.\n\n## Bewertung\n\n## Bewertung'} />
      )

      const ids = Array.from(container.querySelectorAll('h2')).map((heading) => heading.id)
      expect(ids).toEqual(['bewertung', 'bewertung-2', 'bewertung-3'])
    })

    test('two renderers on one page do not number each other', () => {
      const { container } = render(
        <>
          <MarkdownRenderer content={'## Bewertung\n\n## Bewertung'} />
          <MarkdownRenderer content={'## Bewertung'} />
        </>
      )

      const ids = Array.from(container.querySelectorAll('h2')).map((heading) => heading.id)
      expect(ids).toEqual(['bewertung', 'bewertung-2', 'bewertung'])
    })

    test('re-rendering the same document does not renumber it', () => {
      const { container, rerender } = render(
        <MarkdownRenderer content={'## Bewertung\n\n## Bewertung'} />
      )
      rerender(<MarkdownRenderer content={'## Bewertung\n\n## Bewertung'} className="x" />)

      const ids = Array.from(container.querySelectorAll('h2')).map((heading) => heading.id)
      expect(ids).toEqual(['bewertung', 'bewertung-2'])
    })

    test('a heading inside fenced code is sample text and takes no id', () => {
      const { container } = render(
        <MarkdownRenderer
          content={'## Bewertung\n\n```markdown\n## Bewertung\n```\n\n## Bewertung'}
        />
      )

      const ids = Array.from(container.querySelectorAll('h2')).map((heading) => heading.id)
      expect(ids).toEqual(['bewertung', 'bewertung-2'])
    })

    test('the anchor scroll target of a repeated heading is the second one', () => {
      const scrollIntoView = vi.fn()
      const { container } = render(
        <MarkdownRenderer content={'## Bewertung\n\n## Bewertung\n\n[Zur zweiten](#bewertung-2)'} />
      )
      const second = container.querySelectorAll('h2')[1]
      second.scrollIntoView = scrollIntoView

      fireEvent.click(screen.getByRole('link', { name: 'Zur zweiten' }))

      expect(scrollIntoView).toHaveBeenCalled()
    })
  })

  describe('links', () => {
    test('external links open in new tab', () => {
      render(<MarkdownRenderer content="[Link](https://example.com)" />)

      const link = screen.getByRole('link', { name: 'Link' })
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    })

    test('anchor links do not open in new tab', () => {
      render(<MarkdownRenderer content="[Introduction](#introduction)" />)

      const link = screen.getByRole('link', { name: 'Introduction' })
      expect(link).toHaveAttribute('href', '#introduction')
      expect(link).not.toHaveAttribute('target', '_blank')
    })

    test('anchor links scroll to the target heading', () => {
      const scrollMock = vi.fn()
      vi.spyOn(document, 'getElementById').mockReturnValue({
        scrollIntoView: scrollMock,
      } as unknown as HTMLElement)

      render(
        <MarkdownRenderer
          content={`[Go to section](#my-section)\n\n## My Section\n\nContent here.`}
        />
      )

      const link = screen.getByRole('link', { name: 'Go to section' })
      fireEvent.click(link)

      expect(document.getElementById).toHaveBeenCalledWith('my-section')
      expect(scrollMock).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })

      vi.restoreAllMocks()
    })

    test('gives a German heading an id that survives its umlauts', () => {
      render(<MarkdownRenderer content={'## Brandschutz für Gebäude'} />)

      expect(screen.getByRole('heading', { name: 'Brandschutz für Gebäude' })).toHaveAttribute(
        'id',
        'brandschutz-fuer-gebaeude'
      )
    })

    test('in-app links stay in the same tab', () => {
      render(<MarkdownRenderer content="[AW 38](/app/projects/p1/model?element=abc)" />)

      const link = screen.getByRole('link', { name: 'AW 38' })
      expect(link).toHaveAttribute('href', '/app/projects/p1/model?element=abc')
      expect(link).not.toHaveAttribute('target')
    })

    test('a protocol-relative href is external, however much it looks internal', () => {
      render(<MarkdownRenderer content="[Link](//evil.example/app/projects/p1/model)" />)

      const link = screen.getByRole('link', { name: 'Link' })
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    })

    test('a surface that knows the destination renders it itself', () => {
      render(
        <InternalLinkProvider
          render={({ href, children }) => <span data-testid="custom">{`${children}@${href}`}</span>}
        >
          <MarkdownRenderer content="[AW 38](/app/projects/p1/model?element=abc)" />
        </InternalLinkProvider>
      )

      expect(screen.getByTestId('custom')).toHaveTextContent(
        'AW 38@/app/projects/p1/model?element=abc'
      )
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    })

    test('leaves ASCII heading ids exactly as they were', () => {
      render(<MarkdownRenderer content={'## Section 1.2 Overview'} />)

      expect(screen.getByRole('heading', { name: 'Section 1.2 Overview' })).toHaveAttribute(
        'id',
        'section-12-overview'
      )
    })
  })

  describe('task lists (GFM)', () => {
    test('renders checkboxes without list bullets', () => {
      const { container } = render(
        <MarkdownRenderer content={'- [x] Nachweis erbracht\n- [ ] Nachweis offen'} />
      )

      expect(container.querySelectorAll('input')).toHaveLength(0)
      const marks = container.querySelectorAll('[data-testid="task-mark"]')
      expect(marks).toHaveLength(2)
      expect(marks[0]).toHaveAttribute('data-done', 'true')
      expect(marks[1]).toHaveAttribute('data-done', 'false')
      expect(container.querySelector('ul')?.className).toContain('list-none')
    })

    test('a screen reader hears the state as a word, not a glyph', () => {
      const { container } = render(
        <I18nProvider initialLocale="de" fixedLocale>
          <MarkdownRenderer content={'- [x] Nachweis erbracht\n- [ ] Nachweis offen'} />
        </I18nProvider>
      )
      const marks = container.querySelectorAll('[data-testid="task-mark"]')
      expect(marks[0]).toHaveTextContent(commonCopy.messages.de.markdown.taskDone)
      expect(marks[1]).toHaveTextContent(commonCopy.messages.de.markdown.taskOpen)
    })
  })

  describe('images', () => {
    test('draws an image from another host as a link, so nothing is fetched without a click', () => {
      const { container } = render(
        <MarkdownRenderer content={'![Grundriss](https://attacker.test/p?d=secret) and ![](//evil.test/x.png)'} />
      )

      expect(container.querySelector('img')).toBeNull()
      const links = container.querySelectorAll('a')
      expect(links[0]).toHaveAttribute('href', 'https://attacker.test/p?d=secret')
      expect(links[0]).toHaveTextContent('Grundriss')
      expect(links[1]).toHaveAttribute('href', '//evil.test/x.png')
    })
  })

  describe('math (KaTeX)', () => {
    test('leaves a lone dollar sign in prose untouched', () => {
      render(<MarkdownRenderer content="The permit fee was 5 dollars, not $." />)

      expect(screen.getByText(/The permit fee was 5 dollars/)).toBeInTheDocument()
    })

    test('does not crash on malformed TeX (throwOnError: false)', () => {
      const { container } = render(<MarkdownRenderer content={'Broken: $\\frac{1}$ here.'} />)

      expect(container.querySelector('.markdown-content')).toBeInTheDocument()
    })
  })

  describe('the streaming stabilizer closes a bold phrase the last line has opened', () => {
    test('closes it at the last word', () => {
      expect(stabilizeStreamingMarkdown('**Die Außentreppe ist ')).toBe('**Die Außentreppe ist**')
    })

    test('leaves a closed phrase, a code span, an open fence and a table row alone', () => {
      expect(stabilizeStreamingMarkdown('**fertig** und ')).toBe('**fertig** und ')
      expect(stabilizeStreamingMarkdown('Code `**x ')).toBe('Code `**x ')
      expect(stabilizeStreamingMarkdown('```\n**x ')).toBe('```\n**x ')
      const row = '| a | b |\n| --- | --- |\n| **x | '
      expect(stabilizeStreamingMarkdown(row)).toBe(row)
    })

    test('leaves a phrase with nothing in it yet', () => {
      expect(stabilizeStreamingMarkdown('Text **')).toBe('Text **')
    })
  })

  describe('the streaming stabilizer is linear in the length of a line', () => {
    test('a run of half a million tabs under a table is finished, which only a linear scan does', () => {
      const content = `| Bauteil | REI |\n${'\t'.repeat(500_000)}|\n`

      expect(stabilizeStreamingMarkdown(content)).toContain('Bauteil')
    })

    test('a real delimiter row is still recognised, so the table is not escaped', () => {
      const table = '| Bauteil | REI |\n| :--- | ---: |\n| Wand | 90 |'

      expect(stabilizeStreamingMarkdown(table)).toBe(table)
    })

    test('a data row of negative numbers is not mistaken for a delimiter row', () => {
      const partial = '| Differenz |\n| -3 |'

      expect(stabilizeStreamingMarkdown(partial)).toBe('\\| Differenz \\|\n\\| -3 \\|')
    })

    test('leaves pipes and backslashes alone inside a code block still open', () => {
      const code = '```ts\ntype A =\n  | \'a\\n\'\n  | \'b\''
      expect(stabilizeStreamingMarkdown(code)).toBe(code)
    })

    test('a half-arrived fence is left for the parser, which already runs it to the end', () => {
      const partial = 'Vorher\n\n```mermaid\ngraph TD\n  A -->'

      expect(stabilizeStreamingMarkdown(partial)).toBe(partial)
    })

    test('a header-only table is still deferred until its delimiter row arrives', () => {
      const partial = '| Bauteil | REI |'

      expect(stabilizeStreamingMarkdown(partial)).toBe('\\| Bauteil \\| REI \\|')
    })
  })

  describe('tables as checklists', () => {
    test('a Status cell renders as a mark with its word; other cells stay text', () => {
      const table = [
        '| Kriterium | Status | Grund |',
        '|---|---|---|',
        '| Fluchtweglänge | erfüllt | 38 m ≤ 40 m |',
        '| Zweiter Fluchtweg | offen | noch nicht geplant, offen bis zur Einreichung |',
      ].join('\n')
      render(<MarkdownRenderer content={table} />)
      const marks = screen.getAllByTestId('status-mark')
      expect(marks.map((m) => [m.textContent, m.getAttribute('data-tone')])).toEqual([
        ['erfüllt', 'success'],
        ['offen', 'warning'],
      ])
      expect(
        screen
          .getByText('noch nicht geplant, offen bis zur Einreichung')
          .closest('[data-testid="status-mark"]')
      ).toBeNull()
    })
  })
})

describe('a streamed answer', () => {
  test('is rendered with a run of half a million blanks inside it, which only a linear reader ever finishes', () => {
    const { container } = render(<MarkdownRenderer content={`a${' '.repeat(500_000)}x`} isStreaming />)
    expect(container.textContent).toMatch(/^a\s+x/)
  })
})

describe('line breaks a person typed', () => {
  const typed = 'Bitte prüfen:\nTreppenhaus\n**Aufzug\nKeller**'
  const breaksIn = (keepLineBreaks: boolean, content = typed) =>
    render(<MarkdownRenderer content={content} keepLineBreaks={keepLineBreaks} />).container.querySelectorAll('br').length

  test('stand where they were typed, inside emphasis too', () => {
    expect(breaksIn(true)).toBe(3)
  })

  test('are folded in prose the renderer was not asked to keep them in', () => {
    expect(breaksIn(false)).toBe(0)
  })

  test('leave code as it was written', () => {
    expect(breaksIn(true, '```\na\nb\n```')).toBe(0)
  })
})
