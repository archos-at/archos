import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { DocumentVersionDiff } from './document-version-diff'

const renderDiff = (from: string, to: string) =>
  render(
    <DocumentVersionDiff
      from={{ versionNumber: 1, content: from }}
      to={{ versionNumber: 2, content: to }}
    />,
  )

const rowKinds = (): (string | null)[] =>
  screen.getAllByTestId('document-version-diff-row').map((row) => row.getAttribute('data-kind'))

describe('DocumentVersionDiff', () => {
  it('does not call two texts identical when only their beginnings were compared', () => {
    render(<DocumentVersionDiff from={{ versionNumber: 1, content: 'eins\n' }} to={{ versionNumber: 2, content: 'eins\n' }} startsOnly />)

    expect(screen.getByTestId('document-version-diff-identical')).toHaveTextContent('The compared beginnings are identical.')
    expect(screen.getByTestId('document-version-diff-starts-only')).toBeInTheDocument()
  })

  it('marks a replaced line as one removal and one addition, in reading order', () => {
    renderDiff('Gebäudeklasse 4\n', 'Gebäudeklasse 5\n')

    expect(rowKinds()).toEqual(['removed', 'added'])
    expect(screen.getByTestId('document-version-diff-counts')).toHaveTextContent('1 line added')
    expect(screen.getByTestId('document-version-diff-counts')).toHaveTextContent('1 line removed')
  })

  it('leaves an unchanged line unmarked when one is inserted above it', () => {
    renderDiff('eins\nzwei\n', 'eins\nneu\nzwei\n')

    expect(rowKinds()).toEqual(['context', 'added', 'context'])
  })

  it('says so rather than showing an empty list when the versions are identical', () => {
    renderDiff('unverändert\n', 'unverändert\n')

    expect(screen.getByTestId('document-version-diff-identical')).toBeInTheDocument()
    expect(screen.queryByTestId('document-version-diff-rows')).not.toBeInTheDocument()
    expect(screen.queryByTestId('document-version-diff-counts')).not.toBeInTheDocument()
  })

  it('folds a long unchanged run into one counted gap', () => {
    const filler = Array.from({ length: 40 }, (_, index) => `Zeile ${index + 1}`)
    renderDiff([...filler, 'Schluss'].join('\n'), [...filler, 'Schluss, neu'].join('\n'))

    const gaps = screen.getAllByTestId('document-version-diff-gap')
    expect(gaps).toHaveLength(1)
    expect(gaps[0]).toHaveTextContent('37 lines unchanged')
  })

  it('carries a word for every marker, because the markers are aria-hidden', () => {
    renderDiff('alt\n', 'neu\n')

    const [removed, added] = screen.getAllByTestId('document-version-diff-row')
    expect(within(removed).getByText(/removed/)).toBeInTheDocument()
    expect(within(added).getByText(/added/)).toBeInTheDocument()
  })

  it('renders a blank line as a row rather than collapsing it away', () => {
    renderDiff('eins\n\nzwei\n', 'eins\nzwei\n')

    expect(rowKinds()).toContain('removed')
  })
})
