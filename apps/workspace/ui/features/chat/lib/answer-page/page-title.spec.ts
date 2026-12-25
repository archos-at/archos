// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { validateDocumentName } from '@/lib/documents/display-name'
import { MAX_PAGE_TITLE } from '@/lib/pages/page-limits'
import { answerPageTitle } from './page-title'

const title = (text: string, question: string | null = null) => answerPageTitle({ text, question, untitled: 'Antwort' })

describe('what a page made of an answer is called', () => {
  it('is its first heading, as plain words', () => {
    expect(title('Vorab ein Satz.\n\n## Die **Fluchttreppe** im `Hof` [1, 2]\n\n# Später')).toBe('Die Fluchttreppe im Hof')
    expect(title('Fluchtwege\n==========\n\nText')).toBe('Fluchtwege')
  })

  it('looks past a heading without words and past what only looks like one in a listing', () => {
    expect(title('```\n# kein Titel\n```\n\n## [3]\n\n## Rauchabzug')).toBe('Rauchabzug')
  })

  it('is the question when the answer has no heading, cut between two words', () => {
    expect(title('Ja.', 'Darf die Tür nach innen aufgehen?')).toBe('Darf die Tür nach innen aufgehen?')
    const long = title('Ja.', 'Welche Anforderungen gelten für die Fluchttreppe im Hof, wenn das Dachgeschoß später ausgebaut wird?')
    expect(long).toBe('Welche Anforderungen gelten für die Fluchttreppe im Hof, wenn das Dachgeschoß…')
  })

  it('takes the first line of a question that has several', () => {
    expect(title('Ja.', '\n  Stimmt das so?\nHier der Text dazu.')).toBe('Stimmt das so?')
  })

  it('is never empty', () => {
    expect(title('Ja.')).toBe('Antwort')
    expect(title('Ja.', '  \n ')).toBe('Antwort')
  })

  it('always makes a title a page can have, a slash in it included', () => {
    for (const text of ['## Ja/Nein \\ Vielleicht', `## ${'Fluchtweg '.repeat(40)}`, `## ${'x'.repeat(400)}`]) {
      const named = title(text)
      expect(named.length).toBeLessThanOrEqual(MAX_PAGE_TITLE)
      expect(validateDocumentName(`${named}.md`, { isTitle: true }).ok).toBe(true)
    }
    expect(title('## Ja/Nein')).toBe('Ja/Nein')
  })
})
