import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { VisibilityPicker } from './visibility-chip'

const person = (personId: string, name: string, external: boolean): ReviewPersonView => ({
  personId,
  name,
  role: 'responds',
  label: external ? 'MEP' : null,
  external,
  response: null,
  responseNote: null,
  respondedAt: null,
})

const OFFICE = [person('p-anna', 'Anna Erste', false)]
const WITH_GUEST = [...OFFICE, person('p-gast', 'Gerd Gast', true)]

describe('who outside the office sees an annotation', () => {
  it('says nothing while the round has no guests, since only the office can see it', () => {
    render(<VisibilityPicker people={OFFICE} sharedWith={[]} editable onChange={vi.fn()} />)
    expect(screen.queryByTestId('thread-visibility')).toBeNull()
  })

  it('says nothing to a reader who may not change it while only the office sees it', () => {
    render(<VisibilityPicker people={WITH_GUEST} sharedWith={[]} editable={false} onChange={vi.fn()} />)
    expect(screen.queryByTestId('thread-visibility')).toBeNull()
  })

  it('is a press with its chevron where it can be changed, and plain words where it cannot', () => {
    const { unmount } = render(<VisibilityPicker people={WITH_GUEST} sharedWith={[]} editable onChange={vi.fn()} />)
    const press = screen.getByRole('button', { name: 'Office only' })
    expect(press.className).toMatch(/shadow-press/)
    expect(press.querySelectorAll('svg')).toHaveLength(2)
    unmount()

    render(<VisibilityPicker people={WITH_GUEST} sharedWith={['p-gast']} editable={false} onChange={vi.fn()} />)
    expect(screen.getByTestId('thread-visibility')).toHaveTextContent('Visible to: MEP')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
