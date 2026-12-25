import { render, screen, within } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { CALLOUT_TONES } from '@/lib/text/page-directives'

import { InternalLinkProvider } from './internal-link-context'
import { MarkdownRenderer } from './MarkdownRenderer'

const HREF = '/app/office-shelf?folder=a&doc=6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f'

const textOf = (content: string): string => render(<MarkdownRenderer content={content} />).container.textContent ?? ''

describe(':::callout', () => {
  it.each(CALLOUT_TONES)('stands out as a named note with a glyph and the word for its tone: %s', (tone) => {
    render(<MarkdownRenderer content={`:::callout{tone="${tone}"}\nFrist **12. März**.\n:::`} />)
    const word = pagesCopy.messages.en.callout.tones[tone]
    const note = screen.getByRole('note', { name: word })
    expect(note).toHaveAttribute('data-tone', tone)
    expect(note.querySelector('svg')).toBeInTheDocument()
    expect(note.querySelector('[data-word]')).toHaveAttribute('data-word', word)
    expect(within(note).getByText('12. März').tagName).toBe('STRONG')
  })

  it('names its tone in the reader’s language', () => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <MarkdownRenderer content={':::callout{tone="warning"}\nx\n:::'} />
      </I18nProvider>
    )
    expect(screen.getByRole('note', { name: 'Achtung' })).toBeInTheDocument()
  })

  it('shows its own emoji in place of the glyph and the word', () => {
    render(<MarkdownRenderer content={':::callout{tone="important" icon="📌"}\nAblage\n:::'} />)
    const note = screen.getByRole('note', { name: pagesCopy.messages.en.callout.tones.important })
    expect(within(note).getByText('📌')).toBeInTheDocument()
    expect(note.querySelector('svg')).toBeNull()
    expect(note.querySelector('[data-word]')).toBeNull()
  })

  it('adds no word of its own to the text, so a mark on a passage finds its place in every language', () => {
    expect(textOf('Davor.\n\n:::callout{tone="warning"}\nFrist beachten.\n:::').replace(/\s+/g, ' ').trim()).toBe('Davor. Frist beachten.')
  })

  it('is an ordinary note when its tone is missing or unknown', () => {
    render(<MarkdownRenderer content={':::callout\na\n:::\n\n:::callout{tone="loud"}\nb\n:::'} />)
    expect(screen.getAllByRole('note').map((note) => note.getAttribute('data-tone'))).toEqual(['note', 'note'])
  })

  it('holds other blocks, and stays under a step instead of moving into its title', () => {
    const { container } = render(
      <MarkdownRenderer
        content={':::procedure\n1. Einreichung\n   :::callout{tone="tip"}\n   - Pläne\n   - Energieausweis\n   :::\n2. Verhandlung\n:::'}
      />
    )
    expect(screen.getByRole('button', { name: /Step 1/ })).not.toHaveTextContent('Pläne')
    expect(within(screen.getByRole('note', { hidden: true })).getAllByRole('listitem', { hidden: true })).toHaveLength(2)
    expect(container.textContent).not.toContain(':::')
  })
})

describe('::::columns', () => {
  const columns = (...words: string[]) => `::::columns\n${words.map((word) => `:::column\n${word}\n:::`).join('\n\n')}\n::::`

  it.each([
    [2, 'grid-cols-[minmax(0,1fr)]', '@md:grid-cols-2'],
    [3, 'grid-cols-[minmax(0,1fr)]', '@xl:grid-cols-3'],
    [4, 'grid-cols-[minmax(0,1fr)]', '@2xl:grid-cols-4'],
  ])('puts %i columns under each other, and side by side where there is room', (count, stacked, beside) => {
    render(<MarkdownRenderer content={columns(...Array.from({ length: count }, (_, at) => `Spalte ${at + 1}`))} />)
    const laid = screen.getByTestId('markdown-columns')
    expect([...laid.children].map((column) => column.textContent?.trim())).toEqual(Array.from({ length: count }, (_, at) => `Spalte ${at + 1}`))
    expect(laid).toHaveClass(stacked, beside)
  })

  it.each([
    ['one column', columns('allein')],
    ['more than four', columns('a', 'b', 'c', 'd', 'e')],
    ['something beside the columns', '::::columns\ndavor\n\n:::column\na\n:::\n\n:::column\nb\n:::\n::::'],
    ['a column on its own', ':::column\na\n:::'],
  ])('keeps the content in reading order, without a grid: %s', (_, content) => {
    const { container } = render(<MarkdownRenderer content={content} />)
    expect(screen.queryByTestId('markdown-columns')).toBeNull()
    expect(container.textContent).toContain('a')
    expect(container.textContent).not.toContain('::')
  })
})

describe('::page and ::file', () => {
  it.each(['page', 'file'])('links ::%s inside the app, under its title', (name) => {
    render(<MarkdownRenderer content={`Davor.\n\n::${name}[Plan \\[EG\\] 10:30 a:b]{href="${HREF}"}`} />)
    const link = screen.getByRole('link', { name: 'Plan [EG] 10:30 a:b' })
    expect(link).toHaveAttribute('href', HREF)
    expect(link).not.toHaveAttribute('target')
  })

  it('is one link even when its title reads like an address', () => {
    render(<MarkdownRenderer content={`::page[www.example.com]{href="${HREF}"}`} />)
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([HREF])
  })

  it('is drawn by the surface that knows where in-app links lead', () => {
    render(
      <InternalLinkProvider render={({ href, children }) => <span data-testid="custom">{`${children}@${href}`}</span>}>
        <MarkdownRenderer content={`::page[Wandaufbau]{href="${HREF}"}`} />
      </InternalLinkProvider>
    )
    expect(screen.getByTestId('custom')).toHaveTextContent(`Wandaufbau@${HREF}`)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('goes through the same link safety as a written link', () => {
    const unsafe = 'javascript:alert(1)'
    const written = render(<MarkdownRenderer content={`[x](${unsafe})`} />).container.querySelector('a')
    const card = render(<MarkdownRenderer content={`::page[x]{href="${unsafe}"}`} />).container.querySelector('a')
    expect(card?.outerHTML).toBe(written?.outerHTML)
    expect(card?.getAttribute('href')).not.toContain('javascript')
  })

  it('opens a foreign address as a foreign link, never as a place in the app', () => {
    render(<MarkdownRenderer content={'::page[x]{href="https://example.com/a"}'} />)
    expect(screen.getByRole('link', { name: 'x' })).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('says what it is when it carries no title', () => {
    render(<MarkdownRenderer content={`::page{href="${HREF}"}\n\n::file{href="${HREF}"}`} />)
    const { untitled, card } = pagesCopy.messages.en
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([untitled, card.file])
  })

  it('stands in a quote and in a list', () => {
    const { container } = render(<MarkdownRenderer content={`> ::page[Zitat]{href="${HREF}"}\n\n- ::file[Punkt]{href="${HREF}"}`} />)
    expect(container.querySelector('blockquote a')).toHaveTextContent('Zitat')
    expect(container.querySelector('li a')).toHaveTextContent('Punkt')
  })
})

describe('::contents and ::open-points', () => {
  it('draws nothing for a table of contents, and nothing for open points without a label', () => {
    expect(textOf('Davor.\n\n::contents\n\n::open-points{project="p1"}\n\nDanach.').replace(/\s+/g, ' ').trim()).toBe('Davor. Danach.')
  })

  it('draws open points as their label', () => {
    const { container } = render(<MarkdownRenderer content={'::open-points[Haus A]{project="p1"}'} />)
    expect(container.querySelector('p')).toHaveTextContent(/^Haus A$/)
  })
})

describe(':cite', () => {
  it('names the source behind the words, and links an address', () => {
    expect(textOf('Die Breite:cite[Plan Süd]{document="a.pdf" page="3" quote="mind. 1,20 m"}.')).toBe('Die Breite (Plan Süd).')
    render(<MarkdownRenderer content={'## Breite :cite[§ 88]{url="https://example.org/a"}'} />)
    expect(screen.getByRole('link', { name: /§ 88/ })).toHaveAttribute('href', 'https://example.org/a')
  })
})

describe(':person', () => {
  it('names the person in the text, without the id', () => {
    expect(textOf('Mit :person[Anna Huber]{user="user_01"}, :person[Jo \\[extern\\]]{user="user_02"}:person[Li]{user="user_03"}.')).toBe(
      'Mit @Anna Huber, @Jo [extern]@Li.'
    )
  })

  it('stands in a heading, a table cell and the label of a details block', () => {
    const person = ':person[Anna]{user="user_01"}'
    const { container } = render(<MarkdownRenderer content={`## Mit ${person}\n\n| Wer |\n|---|\n| ${person} |\n\n:::details[Fragen an ${person}]\nx\n:::`} />)
    expect(screen.getByRole('heading')).toHaveTextContent('Mit @Anna')
    expect(container.querySelector('td')).toHaveTextContent('@Anna')
    expect(screen.getByRole('button')).toHaveTextContent('Fragen an @Anna')
  })
})

describe('text that only looks like a page element', () => {
  it.each([
    'Um 10:30 Uhr, Hinweis:Achtung und :person ohne Klammer.',
    'Rolle :person[Anna]{role="u"} ohne Kennung.',
    ':person[Anna] ohne Kennung und :unbekannt[x]{user="user_01"}.',
    '::page[Ohne Ziel]',
    '::page',
    '::page[Plan]{href=/app/a?doc=b}',
    '::contents[Übersicht]',
    '::open-points',
    `::seite[Wandaufbau]{href="${HREF}"}`,
    `Siehe ::page[Wandaufbau]{href="${HREF}"} im Satz.`,
  ])('stays as written: %s', (text) => {
    const { container } = render(<MarkdownRenderer content={text} />)
    expect(container.textContent).toBe(text)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('stays as written in code', () => {
    const { container } = render(<MarkdownRenderer content={'`:person[Anna]{user="user_01"}`'} />)
    expect(container.querySelector('code')).toHaveTextContent(':person[Anna]{user="user_01"}')
  })

  it('still draws an unknown block as its content', () => {
    const { container } = render(<MarkdownRenderer content={':::sidebar{tone="tip"}\nInhalt bleibt.\n:::'} />)
    expect(container.innerHTML).toBe(render(<MarkdownRenderer content={'Inhalt bleibt.'} />).container.innerHTML)
  })
})
