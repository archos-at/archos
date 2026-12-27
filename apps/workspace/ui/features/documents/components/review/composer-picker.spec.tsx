import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { Composer } from './composer'

const ANNA: ReviewPersonView = {
  personId: 'user_anna',
  name: 'Anna Berger',
  role: 'responds',
  label: null,
  external: false,
  response: null,
  responseNote: null,
  respondedAt: null,
}

function renderComposer() {
  const onEscape = vi.fn()
  render(
    <Composer
      placeholder="What it is about"
      submitLabel="Set"
      onSubmit={vi.fn(async () => {})}
      onEscape={onEscape}
      testId="draft-body"
      round={{ people: [ANNA], namesAssignee: true }}
    />
  )
  return { onEscape, field: screen.getByTestId('draft-body') }
}

describe('the @ list of an annotation', () => {
  it('closes on Escape and keeps the draft; the next Escape is the draft’s', async () => {
    const { field, onEscape } = renderComposer()

    await userEvent.type(field, '@')
    await screen.findByTestId('mention-picker')
    await userEvent.keyboard('{Escape}')

    expect(screen.queryByTestId('mention-picker')).toBeNull()
    expect(field).toHaveValue('@')
    expect(onEscape).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(onEscape).toHaveBeenCalledTimes(1)
  })
})
