import { act } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import type { useDocumentReview } from '../../hooks/use-document-review'
import { Harness, scriptedRoom, serve, view } from './review.fixtures'

const GROUP = '7d1b2c3e-0000-4000-8000-000000000001'

const finding = (id: string, number: number, state: 'deviation' | 'undecidable' | 'met' | 'not_read', extra = {}) =>
  view({
    id,
    number,
    shape: 'region',
    x: 0.1 * number,
    y: 0.1,
    w: 0.05,
    h: 0.05,
    authorKind: 'agent',
    status: 'proposed',
    finding: state,
    findingGroupId: GROUP,
    ...extra,
  })

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))

describe('a finding in the review', () => {
  it('says its state in words and a glyph and the first line of its evidence on the row, the rest in the card', async () => {
    serve([
      finding('f1', 1, 'deviation', {
        body: 'Balcony narrower than in the elevation.',
        basis: 'measured 1.18 m +/- 0.02 m\nrequired 1.20 m',
        alsoIn: [{ annotationId: 'b1', documentId: 'doc_2', documentName: 'Elevation East.pdf', number: 3, page: 2 }],
      }),
    ])
    render(<Harness transport={scriptedRoom().transport} />)

    const row = await screen.findByTestId('review-row')
    expect(within(row).getByTestId('mark-row-finding')).toHaveTextContent('Deviation')
    expect(within(row).getByTestId('mark-row-finding').querySelector('[data-finding-glyph="deviation"]')).not.toBeNull()
    expect(within(row).getByTestId('mark-row-evidence')).toHaveTextContent(/^· measured 1.18 m \+\/- 0.02 m$/)
    expect(row).toHaveAccessibleName(/Deviation/)

    await userEvent.click(row)
    const thread = await screen.findByTestId('review-thread')
    expect(within(thread).getByTestId('thread-basis')).toHaveTextContent('required 1.20 m')
    expect(thread).toHaveTextContent('Also in: “Elevation East.pdf”, no. 3, page 2')
  })

  it('draws each state with its own stroke and glyph on the page, so it survives a black-and-white print', async () => {
    serve([finding('d', 1, 'deviation'), finding('u', 2, 'undecidable'), finding('n', 3, 'not_read')])
    render(<Harness transport={scriptedRoom().transport} />)

    const regions = await screen.findAllByTestId('review-region')
    const byState = Object.fromEntries(regions.map((region) => [region.getAttribute('data-finding'), region]))
    expect(byState.deviation?.className).toContain('border-double')
    expect(byState.undecidable?.className).toContain('border-dotted')
    expect(byState.not_read?.getAttribute('style')).toContain('repeating-linear-gradient')
    for (const region of regions) expect(region.className).not.toContain('border-dashed')
    const tags = screen.getAllByTestId('review-finding-tag')
    expect(tags.map((tag) => tag.querySelector('[data-finding-glyph]')?.getAttribute('data-finding-glyph'))).toEqual([
      'deviation',
      'undecidable',
      'not_read',
    ])
  })

  it('hides what was met until asked for, on the list and on the page, and says how many it hides', async () => {
    serve([finding('d', 1, 'deviation'), finding('m', 2, 'met'), view({ id: 'plain', number: 3 })])
    let review: ReturnType<typeof useDocumentReview> | null = null
    render(<Harness transport={scriptedRoom().transport} onReady={(next) => (review = next)} />)

    await screen.findAllByTestId('review-row')
    expect(screen.getByRole('button', { name: 'Waiting on you · 1' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByTestId('review-row')).toHaveLength(1)
    expect(screen.getAllByTestId('review-finding-tag')).toHaveLength(1)
    const hidden = screen.getByTestId('review-finding-met-hidden')
    expect(hidden).toHaveTextContent('1 met finding hidden')

    await userEvent.click(hidden)
    expect(review!.findingFilter).toBe('met')
    expect(screen.getAllByTestId('review-row')).toHaveLength(1)
    expect(within(screen.getByTestId('review-row')).getByTestId('mark-row-finding')).toHaveTextContent('Met')

    act(() => review!.setFindingFilter('undecidable'))
    expect(screen.queryAllByTestId('review-row')).toHaveLength(0)
    expect(screen.getByTestId('review-empty')).toHaveTextContent('No such findings')
  })

  it('offers no filter by finding on a document without any finding', async () => {
    serve([view({ id: 'plain', number: 1 })])
    render(<Harness transport={scriptedRoom().transport} />)

    await screen.findByTestId('review-row')
    expect(screen.queryByTestId('review-finding-filter')).toBeNull()
  })

  it('links the thread to the same finding on another document', async () => {
    serve([
      finding('f1', 1, 'deviation', {
        status: 'open',
        acceptedBy: 'user_me',
        alsoIn: [{ annotationId: 'b1', documentId: 'doc_2', documentName: 'Elevation East.pdf', number: 3, page: 2 }],
      }),
    ])
    render(<Harness transport={scriptedRoom().transport} />)

    await userEvent.click(await screen.findByTestId('review-row'))
    const card = await screen.findByTestId('review-thread')
    expect(within(card).getByTestId('thread-finding')).toHaveTextContent('Finding: Deviation')
    expect(within(card).getByTestId('thread-also-in')).toHaveTextContent('Elevation East.pdf')
  })
})
