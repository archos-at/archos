import { expect, test } from 'vitest'
import userEvent from '@testing-library/user-event'
import { useChatStore } from '@/features/chat/store'
import { render, screen } from '@/test-utils'
import { ProjectStarters } from './ProjectStarters'

test('a question about a file of this project goes into the message field, not off to the agent', async () => {
  render(<ProjectStarters starters={[{ kind: 'decisions', documentName: 'Protokoll 3.pdf' }]} />)
  expect(screen.getByText('First questions for your documents')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Protokoll 3\.pdf/ }))
  expect(useChatStore.getState().consumeComposerPrefill()?.text).toBe(
    'What does “Protokoll 3.pdf” say was decided, and what is still open?'
  )
})

test('nothing stands where there is nothing to ask about', () => {
  render(<ProjectStarters starters={[]} />)
  expect(screen.queryByRole('group')).toBeNull()
})
