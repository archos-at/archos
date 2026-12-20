import { describe, expect, it } from 'vitest'
import { render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { I18nProvider } from '@/i18n'
import { VerdictHeaderCard } from './VerdictHeaderCard'

describe('VerdictHeaderCard', () => {
  it('renders confidence as three segments filled to level, and still writes the word', () => {
    render(<VerdictHeaderCard verdict="REI 90" subject="Feuerwiderstand" confidence="medium" />)

    const row = screen.getByText('mittlere Sicherheit').parentElement
    const cells = row?.querySelectorAll('span[aria-hidden="true"] > span') ?? []
    expect(cells).toHaveLength(3)
    expect(Array.from(cells).map((cell) => cell.classList.contains('bg-foreground'))).toEqual([
      true,
      true,
      false,
    ])
  })

  it('leaves the gauge out entirely when the answer carries no confidence', () => {
    const { container } = render(
      <VerdictHeaderCard verdict="Nicht geregelt" subject="Wartungsleiter" confidence={null} />,
    )

    expect(
      container.querySelectorAll('span[aria-hidden="true"] > span'),
      'an empty gauge would read as "lowest confidence", which is a claim the card was not given',
    ).toHaveLength(0)
  })
})

const render = (ui: ReactElement) =>
  rtlRender(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>,
  )
