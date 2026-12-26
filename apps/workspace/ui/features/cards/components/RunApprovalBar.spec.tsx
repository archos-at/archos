import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { useReadRunOfChat, useRunOfChatIsOpen } from '@/features/chat/run-of-chat'
import { RunApprovalBar, useApprovalOfFile } from './RunApprovalBar'

const RUN = '0e1b2c3d-1111-4111-8111-111111111111'
const chat = vi.hoisted(() => ({ id: 's_0e1b2c3d_1111_4111_8111_111111111111', startedByAgent: true, messages: [] as unknown[] }))
const viewer = vi.hoisted(() => ({ id: 'user_mia' }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: viewer.id, name: 'Mia' }, isAuthenticated: true }) }))
vi.mock('@/features/chat/store', () => {
  const state = { projectId: 'proj-1', isStreaming: false, currentConversation: chat }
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
  const open = useRunOfChatIsOpen()
  return run ? <RunApprovalBar run={run} /> : <p>{open ? 'not known yet' : 'no approval'}</p>
}

let current: RunView
let reviews: unknown[]
let reads: number

beforeEach(() => {
  viewer.id = 'user_mia'
  reviews = []
  reads = 0
  chat.id = 's_0e1b2c3d_1111_4111_8111_111111111111'
  chat.startedByAgent = true
  current = view({})
  server.use(
    http.get(`/api/projects/proj-1/runs/${RUN}`, () => {
      reads += 1
      return HttpResponse.json(current)
    }),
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

  it('appears while someone watches the run end, with no answer of their own in between', async () => {
    current = { ...view({}), status: 'running', approval: undefined }
    render(<File format="excel" />)
    await waitFor(() => expect(reads).toBe(1))
    expect(screen.getByText('not known yet')).toBeInTheDocument()
    current = view({})
    expect(await screen.findByRole('button', { name: /Approve and file/ }, { timeout: 6_000 })).toBeInTheDocument()
  }, 10_000)

  it('appears after a waiting run was answered, though the first read still says it waits', async () => {
    current = { ...view({}), status: 'waiting', approval: undefined }
    render(<File format="excel" />)
    await waitFor(() => expect(reads).toBe(1))
    current = view({})
    expect(await screen.findByRole('button', { name: /Approve and file/ }, { timeout: 6_000 })).toBeInTheDocument()
  }, 10_000)

  it('leaves the file to be filed as usual in a chat the agent started without a run, and stops asking', async () => {
    chat.id = 's_0e1b2c3d_1111_4111_8111_222222222222'
    server.use(
      http.get('/api/projects/proj-1/runs/:run', () => {
        reads += 1
        return HttpResponse.json({ error: 'gone' }, { status: 404 })
      }),
    )
    render(<File format="excel" />)
    expect(await screen.findByText('no approval', {}, { timeout: 6_000 })).toBeInTheDocument()
    expect(reads).toBe(2)
    await new Promise((resolve) => setTimeout(resolve, 4_500))
    expect(reads).toBe(2)
  }, 15_000)

  it('finds the run of a chat opened a moment before the run was written down', async () => {
    chat.id = 's_0e1b2c3d_1111_4111_8111_333333333333'
    server.use(
      http.get('/api/projects/proj-1/runs/:run', () => {
        reads += 1
        return reads === 1 ? HttpResponse.json({ error: 'gone' }, { status: 404 }) : HttpResponse.json(view({}))
      }),
    )
    render(<File format="excel" />)
    expect(await screen.findByRole('button', { name: /Approve and file/ }, { timeout: 6_000 })).toBeInTheDocument()
  }, 10_000)

  it('is filed into the project files when its folder is gone, once the approver says so', async () => {
    server.use(
      http.post(`/api/projects/proj-1/runs/${RUN}/review`, async ({ request }) => {
        const body = (await request.json()) as { intoProjectFiles?: boolean }
        reviews.push(body)
        if (!body.intoProjectFiles) return HttpResponse.json({ error: 'no folder', details: { reason: 'folder-unknown' } }, { status: 422 })
        current = view({ state: 'filed', folder: null }, 'doc-1')
        return HttpResponse.json({ run: {} })
      }),
    )
    render(<File format="excel" />)
    await userEvent.click(await screen.findByRole('button', { name: /Approve and file/ }))
    expect(await screen.findByText('The folder Protokolle could not be found for you.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /File it in the project files/ }))
    expect(await screen.findByText('Approved, filed in the project files')).toBeInTheDocument()
    expect(reviews).toEqual([{ decision: 'accepted' }, { decision: 'accepted', intoProjectFiles: true }])
  })

  it('asks for no run in a chat a person started', async () => {
    chat.startedByAgent = false
    render(<File format="excel" />)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.getByText('no approval')).toBeInTheDocument()
    expect(reads).toBe(0)
  })

  it('is filed after a confirmation when it draws on restricted folders', async () => {
    const refusal = { error: 'restricted', code: 'CONFIDENTIAL_RELEASE_REQUIRED', details: { reason: 'confidential-release', sources: [{ kind: 'folder', name: 'Honorar' }] } }
    server.use(
      http.post(`/api/projects/proj-1/runs/${RUN}/review`, async ({ request }) => {
        const body = (await request.json()) as { release?: boolean }
        reviews.push(body)
        if (!body.release) return HttpResponse.json(refusal, { status: 409 })
        current = view({ state: 'filed' }, 'doc-1')
        return HttpResponse.json({ run: {} })
      }),
    )
    render(<File format="excel" />)
    await userEvent.click(await screen.findByRole('button', { name: /Approve and file/ }))
    expect(await screen.findByTestId('draft-confidential-sources')).toHaveTextContent('Honorar')
    await userEvent.click(screen.getByTestId('draft-confidential-confirm'))
    await userEvent.click(screen.getByTestId('draft-confidential-file'))
    expect(await screen.findByText('Approved, filed in Protokolle')).toBeInTheDocument()
    expect(reviews.at(-1)).toEqual({ decision: 'accepted', release: true })
  })
})
