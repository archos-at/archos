import { fireEvent } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import { render, screen } from '@/test-utils'
import { ModelStarters } from './ModelStarters'

const asked = () => screen.getAllByRole('button').map((button) => button.textContent)

test('the selection is offered only when something is selected, and a press fills the message field', () => {
  const { unmount } = render(<ModelStarters model={{ name: 'Lindengasse', selected: 0 }} />)
  const without = asked()
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(useChatStore.getState().consumeComposerPrefill()?.text).toContain('Lindengasse')
  unmount()
  render(<ModelStarters model={{ name: 'Lindengasse', selected: 4 }} />)
  expect(asked()).toHaveLength(3)
  expect(without).not.toContain(asked()[0])
  expect(without).toContain(asked()[1])
})
