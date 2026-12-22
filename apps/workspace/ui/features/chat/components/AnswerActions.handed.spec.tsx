import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { act, render, screen } from '@/test-utils'
import type { IssueOfAnswer } from '@/lib/project-issues/wire'
import { notePointHandedOver } from '../stores/handed-points-store'
import { AnswerActions } from './AnswerActions'

const point = (number: number, assigneeName: string | null): IssueOfAnswer => ({
  id: `i${number}`, projectId: 'p1', number, body: 'Fluchtweg zu lang', status: 'open', assigneeUserId: assigneeName && 'bert', assigneeName, dueOn: null,
  createdBy: 'anna', createdByName: 'Anna', createdAt: '2026-12-20T10:00:00.000Z', closedByName: null, closedAt: null, messageId: 'm1',
})

test('an answer says which open point it became and whose it is, and handing it over again asks first', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ people: [], nextCursor: null })))
  const user = userEvent.setup()
  render(<AnswerActions content="Es sind 43 m." body="Es sind 43 m." documents={[]} conversationId="c1" messageId="m1" projectId="p1" />)
  const button = screen.getByTestId('answer-hand-over')
  expect(button).toHaveTextContent('As open point')

  act(() => notePointHandedOver(point(4, 'Bert')))
  expect(button).toHaveTextContent('Open point 4 · Bert')
  await user.click(button)
  expect(screen.getByRole('dialog', { name: 'Already handed over' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Open point 4/ })).toHaveAttribute('href', '/app/projects/p1/files/open-points?issue=i4')
  expect(screen.getByTestId('hand-over-submit')).not.toBeVisible()

  act(() => notePointHandedOver({ ...point(4, 'Bert'), status: 'resolved' }))
  expect(button).toHaveTextContent('Point 4 · Resolved')
  act(() => notePointHandedOver(point(5, null)))
  expect(button).toHaveTextContent('Handed over as 2 points')
})
