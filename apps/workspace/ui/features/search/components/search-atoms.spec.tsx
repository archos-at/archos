import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { leadUpToMatch } from '../lib/passage-window'
import { FieldShortcut, MatchedText, ResultsBody, useSwitchedView } from './search-atoms'

const inGerman = (ui: ReactElement) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

afterEach(() => {
  vi.restoreAllMocks()
})

describe('FieldShortcut', () => {
  it('names the control key as the shell does, in the reader\'s language', () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32')
    const { container } = inGerman(<FieldShortcut />)
    expect(Array.from(container.querySelectorAll('kbd')).map((key) => key.textContent)).toEqual(['Strg', 'K'])
  })

  it('shows ⌘ on a Mac', () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel')
    const { container } = inGerman(<FieldShortcut />)
    expect(Array.from(container.querySelectorAll('kbd')).map((key) => key.textContent)).toEqual(['⌘', 'K'])
  })
})

describe('leadUpToMatch', () => {
  it('starts a long lead-in a few words before the first match, on a word boundary', () => {
    const lead = 'Laut Gutachten der MA 37 vom Oktober beträgt die maximale '
    const shown = leadUpToMatch([
      { text: lead, match: false },
      { text: 'Fluchtweglänge', match: true },
      { text: ' 40 m.', match: false },
    ])
    expect(shown[0].text.length).toBeLessThanOrEqual(32)
    expect(lead.endsWith(shown[0].text)).toBe(true)
    expect(shown[0].text.startsWith(' ')).toBe(false)
    expect(shown[1]).toEqual({ text: 'Fluchtweglänge', match: true })
  })
})

describe('MatchedText', () => {
  it('lets a file name wrap after an underscore, with its text unchanged', () => {
    const { container } = render(<MatchedText segments={[{ text: '02_', match: false }, { text: 'Ausführungsplanung_Plan', match: true }]} />)
    expect(container.textContent).toBe('02_Ausführungsplanung_Plan')
    expect(Array.from(container.querySelectorAll('wbr')).map((point) => point.previousSibling?.textContent)).toEqual(['_', '_'])
  })
})

describe('ResultsBody', () => {
  it('fades a view in only once the reader has switched to it', () => {
    const fades = () => screen.getByTestId('search-results').classList.contains('animate-arrive')
    const Results = ({ view, empty = false }: { view: string; empty?: boolean }) => {
      const switched = useSwitchedView(view)
      return empty ? null : <ResultsBody key={view} switched={switched} stale={false}>rows</ResultsBody>
    }
    const { rerender } = render(<Results view="register" />)
    expect(fades()).toBe(false)
    rerender(<Results view="list" empty />)
    rerender(<Results view="list" />)
    expect(fades()).toBe(true)
  })
})
