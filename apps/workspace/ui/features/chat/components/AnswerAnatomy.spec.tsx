import { render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, test } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { AnatomyVerdict } from '../lib/answer-meta-cards'
import { AnatomyMasthead } from './AnswerAnatomy'

const render = (ui: ReactElement) =>
  rtlRender(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

const verdictCard: AnatomyVerdict = {
  type: 'verdict_header',
  verdict: 'REI 60',
  subject: 'Feuerwiderstand tragender Bauteile',
  reference: {
    document: 'OIB-Richtlinie 2',
    section: 'Tabelle 1b',
    edition: 'Ausgabe Mai 2023',
    excerpt: null,
  },
  confidence: null,
  confidence_reason: null,
}

const header = (container: HTMLElement): HTMLElement => {
  const found = container.querySelector('header')
  expect(found, 'the masthead always closes over one hairline').not.toBeNull()
  expect(found?.className).toContain('border-b')
  return found as HTMLElement
}

describe('AnatomyMasthead verdict path', () => {
  test('a verdict masthead renders exactly verdict, then summary — nothing else', () => {
    const { container } = render(
      <AnatomyMasthead verdict={verdictCard} summary="In GK 4 gilt REI 60." />
    )
    const head = header(container)
    expect(head.children).toHaveLength(2)
    expect(head.textContent).toContain('Feuerwiderstand tragender Bauteile')
    expect(head.textContent).toContain('REI 60')
    expect(head.textContent).toContain('In GK 4 gilt REI 60.')
    expect(head.textContent?.indexOf('REI 60')).toBeLessThan(
      head.textContent?.indexOf('In GK 4 gilt REI 60.') ?? 0
    )
    expect(screen.getByText('REI 60')).toHaveClass('card-figure-30')
  })

  test("the verdict's own confidence sits beside the figure, as on the retired card", () => {
    render(
      <AnatomyMasthead
        verdict={{ ...verdictCard, confidence: 'high', confidence_reason: 'Direkt aus Tabelle 1b.' }}
        summary="S."
      />
    )
    expect(screen.getByText('hohe Sicherheit')).toBeInTheDocument()
    expect(screen.getByText('Direkt aus Tabelle 1b.')).toBeInTheDocument()
  })

  test("a verdict without a confidence of its own draws no gauge", () => {
    render(<AnatomyMasthead verdict={verdictCard} summary="S." />)
    expect(screen.queryByText('hohe Sicherheit')).toBeNull()
  })

  test('a walkthrough does not wear the verdict gavel even if a verdict is present', () => {
    const { container } = render(
      <AnatomyMasthead
        verdict={verdictCard}
        kind="walkthrough"
        topic="Geländerhöhe bei Balkonen"
        summary="S."
      />
    )
    expect(container.textContent).not.toContain('Feuerwiderstand tragender Bauteile')
    expect(container.textContent).toContain('Geländerhöhe bei Balkonen')
  })
})

describe('AnatomyMasthead context without a title', () => {
  test('a context still orients a summary-only masthead', () => {
    const { container } = render(
      <AnatomyMasthead context="OIB-RL 2, Ausgabe Mai 2023 · Wien" summary="REI 60 in GK 4." />
    )
    const head = header(container)
    expect(head.children).toHaveLength(2)
    expect(head.textContent?.indexOf('OIB-RL 2')).toBeLessThan(
      head.textContent?.indexOf('REI 60') ?? 0
    )
  })

  test('a context alone renders no masthead', () => {
    const { container } = render(<AnatomyMasthead context="Wien" />)
    expect(container.querySelector('header')).toBeNull()
  })
})
