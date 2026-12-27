import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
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

  it('is a button where it can be changed, and plain words where it cannot', () => {
    const { unmount } = render(<VisibilityPicker people={WITH_GUEST} sharedWith={[]} editable onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Office only' })).toBeInTheDocument()
    unmount()

    render(<VisibilityPicker people={WITH_GUEST} sharedWith={['p-gast']} editable={false} onChange={vi.fn()} />)
    expect(screen.getByTestId('thread-visibility')).toHaveTextContent('Visible to: MEP')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('builds a second tick on the first one while that is still on its way, and sends them in order', async () => {
    const two = [...WITH_GUEST, person('p-zwei', 'Zora Zweit', true)]
    let answer = () => {}
    const onChange = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)))
    render(<VisibilityPicker people={two} sharedWith={['p-gast', 'p-zwei']} editable onChange={onChange} />)
    await userEvent.click(screen.getByRole('button'))
    const [gerd, zora] = screen.getAllByRole('checkbox')

    await userEvent.click(gerd!)
    await userEvent.click(zora!)
    expect(gerd).not.toBeChecked()
    expect(zora).not.toBeChecked()
    expect(onChange.mock.calls).toEqual([[['p-zwei']]])

    answer()
    await vi.waitFor(() => expect(onChange.mock.calls).toEqual([[['p-zwei']], [[]]]))
  })
})
