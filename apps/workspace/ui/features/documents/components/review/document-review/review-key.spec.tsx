import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { keyPeople, ReviewKey } from './review-key'
import { render, screen, within } from '@/test-utils'
import { PRODUCT_NAME } from '@/lib/brand'
import type { AnnotationView } from '@/lib/annotations/types'

const mark = (createdBy: string, createdByName: string | null, authorKind: AnnotationView['authorKind'] = 'person') =>
  ({ createdBy, createdByName, authorKind }) as AnnotationView

describe('keyPeople', () => {
  it('lists each person once, in the order they first raised a mark, and leaves the agent out', () => {
    const people = keyPeople([mark('u1', 'Miriam Hofer'), mark('a1', null, 'agent'), mark('u2', 'Anna Berger'), mark('u1', 'Miriam Hofer')])
    expect(people).toEqual([
      { userId: 'u1', name: 'Miriam Hofer' },
      { userId: 'u2', name: 'Anna Berger' },
    ])
  })

  it('names everyone in the review with what they do, their trade first', () => {
    const round = {
      id: 'r1',
      people: [
        { personId: 'u1', name: 'Miriam Hofer', role: 'reviews' as const, label: null, external: false, response: null, responseNote: null, respondedAt: null },
        { personId: 'guest_j', name: 'Jakob Huber', role: 'responds' as const, label: 'Structural', external: true, response: null, responseNote: null, respondedAt: null },
      ],
    }
    expect(keyPeople([mark('u9', 'Someone')], round)).toEqual([
      { userId: 'u1', name: 'Miriam Hofer', does: { role: 'reviews' } },
      { userId: 'guest_j', name: 'Jakob Huber', does: { label: 'Structural' } },
    ])
  })
})

describe('ReviewKey', () => {
  it('names the people of this review and what each mark means', async () => {
    const annotations = [mark('u1', 'Miriam Hofer'), mark('u2', 'Anna Berger'), mark('a1', null, 'agent')]
    render(<ReviewKey annotations={annotations} open onOpenChange={() => {}} />)
    const key = await screen.findByTestId('review-key')
    const people = within(key).getAllByTestId('review-key-person')
    expect(people.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Miriam Hofer'),
      expect.stringContaining('Anna Berger'),
      expect.stringContaining(PRODUCT_NAME),
    ])
    expect(within(key).getByText('Waits on you')).toBeInTheDocument()
    expect(within(key).getByText('Waits on someone else')).toBeInTheDocument()
  })

  it('opens from its button in the bar', async () => {
    let shown = false
    render(<ReviewKey annotations={[]} open={false} onOpenChange={(next) => (shown = next)} />)
    await userEvent.click(screen.getByTestId('review-key-open'))
    expect(shown).toBe(true)
  })
})
