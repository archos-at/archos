import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { MarkedSnippet } from './semantic-match'

const marked = (query: string, text: string): string[] => {
  render(<MarkedSnippet text={text} query={query} />)
  return screen.queryAllByTestId('snippet-match').map((mark) => mark.textContent ?? '')
}

describe('MarkedSnippet', () => {
  it.each([
    ['OIB-Richtlinie', 'Die OIB-Richtlinie 2 regelt den Brandschutz.', ['OIB-Richtlinie']],
    ['U-Wert', 'Der U-Wert der Decke beträgt 0,2.', ['U-Wert']],
    ['Erd- und Obergeschoss', 'Im Erd- und im Obergeschoss.', ['Erd-', 'und', 'Obergeschoss']],
  ])('marks the words of a search with a hyphen (%s)', (query, text, words) => {
    expect(marked(query, text)).toEqual(words)
  })

  it('leaves characters that mean something in a pattern out of the search', () => {
    expect(marked('(Decke* [EG]', 'Die Decke über dem EG.')).toEqual(['Decke'])
  })

  it('shows the snippet as it is without a search', () => {
    expect(marked('', 'Die Decke.')).toEqual([])
    expect(screen.getByText('Die Decke.')).toBeInTheDocument()
  })
})
