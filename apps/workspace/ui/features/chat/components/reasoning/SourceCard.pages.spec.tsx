import { render, screen } from '@/test-utils'
import { describe, test, expect } from 'vitest'
import { BareSourceCard, SourceCard } from './SourceCard'
import { CitationScope } from '../CitationScope'
import type { CitedDocument } from '../../lib/citations'

const document = (loci: CitedDocument['loci']): CitedDocument => ({
  id: 'doc:base:oib-2',
  title: 'OIB-Richtlinie 2',
  fileName: 'OIB-Richtlinie-2.pdf',
  collection: 'base',
  kind: 'building_law',
  tint: 'law',
  loci,
})

const renderCard = (loci: CitedDocument['loci']) => render(<SourceCard document={document(loci)} />)

describe('SourceCard — pages', () => {
  test('a retrieved-but-uncited document still names the pages it was read at', () => {
    renderCard([
      { key: 'p:4', page: 4, isCited: false },
      { key: 'p:9', page: 9, isCited: false },
    ])

    expect(screen.getByText('retrieved, not cited')).toBeInTheDocument()
    expect(screen.getByText('pp. 4, 9')).toBeInTheDocument()
  })

  test('a cited document names only the pages the answer used', () => {
    renderCard([
      { key: 'p:4', page: 4, isCited: false },
      { key: 'p:9', page: 9, isCited: true, number: 1 },
      { key: 'p:12', page: 12, isCited: false },
    ])

    expect(screen.getByText('p. 9')).toBeInTheDocument()
    expect(screen.queryByText('retrieved, not cited')).not.toBeInTheDocument()
  })

  test('a document read across many pages names ranges and counts the rest', () => {
    const read = [2, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36]
    renderCard(read.map((page) => ({ key: `p:${page}`, page, isCited: false })))

    expect(screen.getByText('pp. 2, 4–7, 10–24 +9 more')).toBeInTheDocument()
  })
})

describe('SourceCard — a text file', () => {
  test('names the sections it was read at and no page', () => {
    const page = { ...document([{ key: 'p:4', page: 4, isCited: false }]), title: 'Baubesprechung', fileName: 'Baubesprechung.md' }
    const loci = [{ detail: 'p. 4', repeat: false }, { detail: 'Pkt. 3.1 p. 5', repeat: false }]
    const { container } = render(<SourceCard document={page} loci={loci} />)
    expect(container.textContent).toMatch(/Sec\.\s3\.1/)
    expect(container.textContent).not.toMatch(/p\.\s*[45]/)
    render(<BareSourceCard name="Notiz.txt" loci={[{ detail: 'p. 4', repeat: false }]} />)
    expect(screen.queryByText(/p\.\s*4/)).toBeNull()
  })
})

describe('SourceCard — markers', () => {
  test('a document cited seven times keeps one line of markers beside its places, out of the eyebrow: the first three and the rest as a count', () => {
    const { container } = renderCard(
      [1, 2, 3, 4, 5, 6, 7].map((number) => ({ key: `p:${number}`, page: number, isCited: true, number }))
    )

    const markers = container.querySelector('[data-source-card-markers]')
    expect(markers?.textContent).toBe('[1][2][3]+4')
    expect(markers?.closest('[data-source-kind]')).toBeNull()
    expect(markers?.previousElementSibling?.textContent).toMatch(/^pp\./)
  })
})

describe('SourceCard — a ledger round speaks for its own slot', () => {
  const loci: CitedDocument['loci'] = [
    { key: 'p:4', page: 4, isCited: true, number: 1 },
    { key: 'p:9', page: 9, isCited: true, number: 2 },
  ]

  test('a round that only re-read is one line that says so, its places on hover, instead of counting', () => {
    const { container } = render(<SourceCard document={document(loci)} loci={[{ detail: 'p. 12', repeat: true }]} />)

    expect(container.querySelector('[data-source-card][data-brief]')).not.toBeNull()
    expect(screen.getByText('re-read').parentElement).toHaveAttribute('title', expect.stringMatching(/^already retrieved: p\.\s12$/))
    expect(screen.getByText('already retrieved')).toHaveClass('sr-only')
    expect(screen.queryByText('2 hits')).not.toBeInTheDocument()
    expect(screen.queryByText('pp. 4, 9')).not.toBeInTheDocument()
  })

  test('five clauses of one document are one card listing all five', () => {
    const clauses = ['Pkt. 3.1', 'Pkt. 3.2', 'Pkt. 3.3', 'Pkt. 3.4', 'Pkt. 3.5']
    const { container } = render(
      <SourceCard
        document={document(loci)}
        loci={clauses.map((detail) => ({ detail, repeat: false }))}
      />
    )

    expect(container.querySelectorAll('[data-source-card]')).toHaveLength(1)
    expect(screen.getByText(clauses.join(', '))).toBeInTheDocument()
    expect(screen.queryByText(/already retrieved/)).not.toBeInTheDocument()
    expect(screen.queryByText('2 hits')).not.toBeInTheDocument()
  })

  test('a round that re-fetched only one of its passages marks that one', () => {
    render(
      <SourceCard
        document={document(loci)}
        loci={[
          { detail: 'Pkt. 3.1', repeat: true },
          { detail: 'Pkt. 4.2', repeat: false },
        ]}
      />
    )

    expect(screen.queryByText('2 hits')).not.toBeInTheDocument()
    expect(screen.getByText('(already retrieved)')).toBeInTheDocument()
    expect(screen.getByText('Pkt. 3.1, Pkt. 4.2')).toBeInTheDocument()
  })

  test('a round showing a file for the first time names no locus it did not read', () => {
    render(<SourceCard document={document(loci)} loci={[{ repeat: false }]} />)

    expect(screen.queryByText('2 hits')).not.toBeInTheDocument()
    expect(screen.queryByText('already retrieved')).not.toBeInTheDocument()
    expect(screen.queryByText('pp. 4, 9')).not.toBeInTheDocument()
  })

  test('a bare slot draws the same repeat verdict a carded slot does', () => {
    const { rerender } = render(
      <BareSourceCard name="Reparatur.pdf" loci={[{ detail: 'p. 1', repeat: true }]} />
    )
    expect(screen.getByText('already retrieved')).toBeInTheDocument()

    rerender(
      <BareSourceCard
        name="Reparatur.pdf"
        loci={[
          { detail: 'p. 1', repeat: true },
          { detail: 'p. 4', repeat: false },
        ]}
      />
    )
    expect(screen.queryByText('already retrieved')).not.toBeInTheDocument()
    expect(screen.getByText('(already retrieved)')).toBeInTheDocument()
    expect(screen.getByText('p. 1, p. 4')).toBeInTheDocument()
  })
})

describe('SourceCard — markers', () => {
  const cited = document([{ key: 'p:9', page: 9, isCited: true, number: 1 }])
  const document_ = (): Document => globalThis.document

  test('inside a scope the number is the marker button, beside the card, not in its chip', () => {
    render(
      <CitationScope documents={[cited]} anchorPrefix="answer-source-a-">
        <SourceCard document={cited} />
      </CitationScope>
    )
    const marker = screen.getByRole('button', { name: /^Source 1:/ })
    expect(marker).toHaveAttribute('data-citation-marker', '1')
    expect(marker.parentElement?.closest('button')).toBeNull()
    expect(document_().querySelectorAll('button button')).toHaveLength(0)
  })

  test('outside a scope it stays the text „[1]“', () => {
    render(<SourceCard document={cited} />)
    expect(screen.getByText('[1]')).toBeInTheDocument()
    expect(document_().querySelector('[data-citation-marker]')).toBeNull()
  })
})
