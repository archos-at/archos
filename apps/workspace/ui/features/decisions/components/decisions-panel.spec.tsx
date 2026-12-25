import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/project-issue/issue-fields', () => ({ useIssuePeople: () => ({ people: [{ userId: 'user_ben', name: 'Ben', you: false }] }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/p1/files/decisions',
  useSearchParams: () => nav.params,
}))

const uploads = vi.hoisted(() => ({ finish: () => {}, started: 0 }))
vi.mock('@/features/documents', async (original) => ({
  ...(await original<typeof import('@/features/documents')>()),
  useDocumentUpload: ({ onStored }: { onStored: (stored: { documentId: string; fileName: string }[]) => void }) => ({
    isUploading: false,
    error: null,
    clearError: () => {},
    uploadFiles: (files: File[]) => {
      uploads.started += 1
      uploads.finish = () => onStored(files.map(({ name }) => ({ documentId: `doc-${name}`, fileName: name })))
      return Promise.resolve(files.length)
    },
  }),
}))

import { toast } from 'sonner'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import type { DecisionList, DecisionView } from '@/lib/project-decisions/wire'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { act, render, screen, waitFor, within } from '@/test-utils'
import { decisionFixture as decision, linkTo, waitingFixture as waits } from '../lib/decision-fixture'
import { DecisionsPanel } from './decisions-panel'

interface Sent {
  method: string
  path: string
  body: Record<string, unknown> & { answers?: Record<string, unknown>[] }
}
let log: DecisionView[] = []
let leads = false
let sent: Sent[] = []
let write: (sent: Sent) => Response

const ok = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 })
const refuse = (status: number, reason: string): Response => new Response(JSON.stringify({ error: 'x', code: 'CONFLICT', details: { reason } }), { status })
const list = (): DecisionList => ({ decisions: log, nextCursor: null, hints: [], topics: [...new Set(log.flatMap(({ topic }) => topic ?? []))], mayRecord: true, leads })
const answered = (after: DecisionView): Response => ok({ answered: [{ decisionId: after.id, decision: after, refused: null }] })

beforeEach(() => {
  nav.params = new URLSearchParams()
  window.history.replaceState(null, '', '/app/projects/p1/files/decisions')
  leads = false
  sent = []
  uploads.started = 0
  write = () => ok({ decision: log[0] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') return ok(list())
      const one: Sent = { method, path, body: init?.body ? JSON.parse(String(init.body)) : {} }
      sent.push(one)
      return write(one)
    })
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const show = (opened?: DecisionView): UserEvent => {
  if (opened) nav.params = new URLSearchParams({ decision: opened.id })
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }}>
      <ProjectSectionFrame projectId="p1" projectName="Wohnbau">
        <DecisionsPanel projectId="p1" collectionName={undefined} initial={list()} />
      </ProjectSectionFrame>
    </AppConfigProvider>
  )
  return userEvent.setup()
}
const choose = async (user: UserEvent, item: string): Promise<void> => {
  await user.click(screen.getByTestId('decision-menu'))
  await user.click(await screen.findByTestId(`decision-menu-${item}`))
}
const statements = (): string[] => screen.queryAllByTestId('decision').map((one) => one.textContent ?? '')

describe('folders', () => {
  beforeEach(() => {
    log = [decision(1, 'Zink', { topic: 'Dach' }), waits(2, 'Blech', { topic: 'Dach', waitsForMe: false }), decision(3, 'Eiche', { topic: 'Böden' }), decision(4, 'Baubeginn im Mai')]
  })

  it('shows the folders with what is in them, and below only what lies in none', () => {
    show()
    expect(screen.getAllByTestId('decision-folder').map((one) => one.textContent?.replace(/\s/g, ' '))).toEqual(['Böden1 decision', 'Dach1 holds · 1 unconfirmed'])
    expect(statements()).toEqual(['Baubeginn im Mai'])
  })

  it('opens a folder, says so in the address, and goes back', async () => {
    const user = show()
    await user.click(screen.getByRole('button', { name: /Open.*Dach/ }))
    expect(statements()).toEqual(['Zink', 'Unconfirmed Blech'])
    expect(window.location.search).toBe('?folder=Dach')
    expect(screen.queryByTestId('decision-folders')).toBeNull()
  })

  it('opens the folder a linked decision lies in', () => {
    show(log[2])
    expect(statements()).toHaveLength(1)
    expect(statements()[0]).toContain('Eiche')
  })

  it('opens a link to a replaced decision even where nothing else is left in its folder', () => {
    log = [decision(1, 'Linoleum', { topic: 'Böden', standing: 'replaced' })]
    show(log[0])
    expect(statements()[0]).toContain('Linoleum')
  })

  it('searches across all folders and names the folder of each hit', async () => {
    const user = show()
    await user.type(screen.getByRole('textbox', { name: 'Search the decisions' }), 'e')
    await waitFor(() => expect(screen.queryByTestId('decision-folders')).toBeNull())
    expect(screen.getAllByTestId('decision-topic-section').map((one) => within(one).getByRole('heading').textContent)).toEqual(['Böden', 'Dach', 'No folder'])
  })

  it('leaves renaming to whoever leads the project', () => {
    show()
    expect(screen.queryByRole('button', { name: /More.*Dach/ })).toBeNull()
  })

  it('needs no folders at all', () => {
    log = [decision(1, 'Zink')]
    show()
    expect(screen.queryByTestId('decision-folders')).toBeNull()
    expect(statements()).toEqual(['Zink'])
  })
})

describe('answering', () => {
  it('sends the yes for the words the person read, not for words that came in meanwhile', async () => {
    log = [waits(1, 'Kappung 1 %')]
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    log = [waits(1, 'Kappung 9 %', { revision: 2 })]
    write = () => refuse(409, 'decision-moved-on')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(statements()[0]).toContain('9 %'))
    expect(screen.getByTestId('decision-answer')).toHaveTextContent('Kappung 1 %')
    await user.click(screen.getByTestId('decision-answer-yes'))
    await waitFor(() => expect(sent[0]?.body.answers?.[0]).toMatchObject({ revision: 1, answer: 'yes' }))
    await waitFor(() => expect(screen.getByTestId('decision-answer')).toHaveTextContent('Kappung 9 %'))
  })

  it('shows what already holds and replaces it with the yes', async () => {
    const holds = decision(2, 'Attika 1,10 m')
    const beside = { decisionId: holds.id, number: 2, statement: holds.statement, topic: null, appliesTo: null }
    log = [waits(1, 'Attika 1,00 m', { alongside: [beside] }), holds]
    write = ({ method }) => (method === 'PUT' ? ok({ decision: { ...log[0], revision: 2 } }) : answered(log[0]))
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(within(screen.getByTestId('decision-already-holds')).getByTestId('decision-answer-replace'))
    await user.click(screen.getByTestId('decision-answer-yes'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[0].body).toEqual({ revision: 1, replaces: [{ decisionId: holds.id }] })
    expect(sent[1].body.answers?.[0]).toMatchObject({ revision: 2, answer: 'yes' })
  })

  it('offers no replacing where the earlier one holds for more', async () => {
    log = [waits(1, 'Attika 1,00 m', { appliesTo: 'Haus B', alongside: [{ decisionId: 'x', number: 2, statement: 'Attika 1,10 m', topic: null, appliesTo: null }] })]
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    expect(screen.getByRole('heading', { name: 'Haus B Attika 1,00 m' })).toBeInTheDocument()
    expect(screen.getByTestId('decision-already-holds')).toHaveTextContent('Attika 1,10 m')
    expect(screen.queryByTestId('decision-answer-replace')).toBeNull()
  })

  it('keeps a colleague’s new wording when somebody else is named as the decider', async () => {
    log = [waits(1, 'Eichenparkett')]
    const user = show(log[0])
    write = ({ body }) => (body.answers?.[0].revision === log[0].revision ? answered(log[0]) : refuse(409, 'decision-moved-on'))
    await choose(user, 'answer')
    await user.click(await screen.findByTestId('decision-answer-wrong'))
    await user.click(screen.getByTestId('decision-decider'))
    await user.click(await screen.findByRole('option', { name: 'Ben' }))
    log = [waits(1, 'Lärchenparkett', { revision: 2 })]
    await user.click(screen.getByTestId('decision-otherwise-save'))
    await waitFor(() => expect(screen.getByTestId('decision-statement-edit')).toHaveValue('Lärchenparkett'))
    await user.click(screen.getByTestId('decision-otherwise-save'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 2, answer: 'someone_else', decidedByUserId: 'user_ben' })
  })
})

describe('correcting', () => {
  it('shows what a colleague changed and saves on top of it', async () => {
    log = [decision(1, 'Eichenparkett', { may: { correct: true } })]
    const user = show(log[0])
    write = ({ body }) => (body.revision === log[0].revision ? ok({ decision: log[0] }) : refuse(409, 'decision-moved-on'))
    await choose(user, 'correct')
    await user.type(screen.getByTestId('decision-reason-edit'), 'Pflege')
    log = [decision(1, 'Lärchenparkett', { revision: 2, may: { correct: true } })]
    await user.click(screen.getByTestId('decision-correct-save'))
    await waitFor(() => expect(screen.getByTestId('decision-statement-edit')).toHaveValue('Lärchenparkett'))
    await user.click(screen.getByTestId('decision-correct-save'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1].body).toEqual({ revision: 2, reason: 'Pflege' })
  })

  it('does not put back what a colleague changed in what it replaces', async () => {
    const [first, second] = [decision(2, 'Fliesen'), decision(3, 'Teppich')]
    const may = { correct: true, replace: true }
    log = [decision(1, 'Parkett', { may }), first, second]
    const user = show(log[0])
    write = () => refuse(409, 'decision-moved-on')
    await choose(user, 'correct')
    await user.click(screen.getByTestId('decision-changes'))
    await user.click(await screen.findByRole('option', { name: 'Teppich' }))
    log = [decision(1, 'Parkett', { may, revision: 2, replaces: [linkTo(first)] }), first, second]
    await user.click(screen.getByTestId('decision-correct-save'))
    await waitFor(() => expect(screen.getByTestId('decision-changes')).toHaveTextContent('Fliesen'))
    expect(screen.getByTestId('decision-correct-save')).toBeDisabled()
  })
})

it('records one sentence in the opened folder, with nothing else to fill in', async () => {
  log = [decision(1, 'Zink', { topic: 'Dach' })]
  const saved = decision(2, 'Rinne außen', { topic: 'Dach' })
  write = () => ok({ decision: saved })
  const user = show(log[0])
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Rinne außen{Enter}')
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toEqual({ newDecisionId: expect.any(String), statement: 'Rinne außen', topic: 'Dach' })
})

describe('reminding', () => {
  it('asks the person again and says so', async () => {
    log = [waits(1, 'Blech', { waitsForMe: false, may: { remind: true } })]
    const user = show(log[0])
    write = () => ok({ reminded: 1 })
    await choose(user, 'remind')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Anna was reminded.'))
    expect(sent[0].path).toContain(`${log[0].id}/remind`)
  })

  it('says why nobody was reminded', async () => {
    log = [waits(1, 'Blech', { waitsForMe: false, may: { remind: true } })]
    const user = show(log[0])
    write = () => refuse(409, 'reminded-today')
    await choose(user, 'remind')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('They were already reminded today.'))
  })
})

describe('attaching', () => {
  const plan = (name: string): File => new File(['x'], name, { type: 'application/pdf' })
  const attachWindow = async (): Promise<UserEvent> => {
    log = [decision(1, 'Zink', { may: { attach: true } })]
    const user = show(log[0])
    await choose(user, 'attach')
    return user
  }

  it('attaches what was uploaded', async () => {
    const user = await attachWindow()
    await user.upload(await screen.findByTestId('decision-attach-input'), plan('Plan.pdf'))
    act(() => uploads.finish())
    await waitFor(() => expect(sent[0]?.body).toEqual({ revision: 1, documentIds: ['doc-Plan.pdf'] }))
  })

  it('attaches nothing once the window was closed', async () => {
    const user = await attachWindow()
    await user.upload(await screen.findByTestId('decision-attach-input'), plan('Plan.pdf'))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('decision-attach')).toBeNull())
    act(() => uploads.finish())
    expect(sent).toEqual([])
  })

  it('says how many fit before it uploads any', async () => {
    const user = await attachWindow()
    await user.upload(
      await screen.findByTestId('decision-attach-input'),
      Array.from({ length: 11 }, (_, index) => plan(`${index}.pdf`))
    )
    expect(await screen.findByText('You can attach at most 10 at once.')).toBeInTheDocument()
    expect(uploads.started).toBe(0)
  })
})
