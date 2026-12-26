import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { server } from '@/mocks/server'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { useReadRunOfChat } from '@/features/runs/hooks/use-run-of-chat'
import { RunApprovalBar, useApprovalOfFile } from './RunApprovalBar'

const RUN = '0e1b2c3d-1111-4111-8111-111111111111'
const viewer = vi.hoisted(() => ({ id: 'user_mia' }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: viewer.id, name: 'Mia' }, isAuthenticated: true }) }))
vi.mock('@/features/chat/store', () => {
  const state = { projectId: 'proj-1', isStreaming: false, currentConversation: { id: 's_0e1b2c3d_1111_4111_8111_111111111111' } }
  const useChatStore = (selector: (s: typeof state) => unknown) => selector(state)
  useChatStore.getState = () => state
  return { useChatStore }
})

type Approval = NonNullable<RunView['approval']>
const view = (approval: Partial<Approval>, filedDocumentId: string | null = null): RunView => ({
  runId: RUN,
  taskId: 'def-1',
  conversationId: null,
  messageId: null,
  status: 'succeeded',
  ledger: null,
  report: { text: null, truncated: false, filedDocumentId },
  approval: { state: 'open', format: 'excel', approverUserId: 'user_mia', approverName: 'Mia', folder: 'Protokolle', ...approval },
})

function File({ format }: { format: string }) {
  useReadRunOfChat()
  const run = useApprovalOfFile(format)
  return run ? <RunApprovalBar run={run} /> : <p>no approval</p>
}

let current: RunView
let reviews: unknown[]

beforeEach(() => {
  viewer.id = 'user_mia'
  reviews = []
  current = view({})
  server.use(
    http.get(`/api/projects/proj-1/runs/${RUN}`, () => HttpResponse.json(current)),
    http.post(`/api/projects/proj-1/runs/${RUN}/review`, async ({ request }) => {
      reviews.push(await request.json())
      current = view({ state: 'filed' }, 'doc-1')
      return HttpResponse.json({ run: {} })
    }),
  )
})

describe('the result of a run that waits for approval', () => {
  it('is filed by one press of its approver, who can then open it', async () => {
    render(<File format="excel" />)
    await userEvent.click(await screen.findByRole('button', { name: /Approve and file/ }))
    expect(await screen.findByText('Approved, filed in Protokolle')).toBeInTheDocument()
    expect(reviews).toEqual([{ decision: 'accepted' }])
    expect(screen.getByTestId('run-approval-open')).toHaveAttribute('href', expect.stringContaining('doc-1'))
    expect(screen.queryByTestId('run-approve')).not.toBeInTheDocument()
  })

  it('names the approver to everyone else and offers them no button', async () => {
    viewer.id = 'user_other'
    render(<File format="excel" />)
    expect(await screen.findByText('Mia approves, then in Protokolle')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('says when filing failed and keeps the button', async () => {
    server.use(http.post(`/api/projects/proj-1/runs/${RUN}/review`, () => HttpResponse.json({ error: 'gone' }, { status: 422 })))
    render(<File format="excel" />)
    await userEvent.click(await screen.findByRole('button', { name: /Approve and file/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Filing did not work')
    expect(screen.getByTestId('run-approve')).toBeInTheDocument()
  })
})
