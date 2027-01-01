import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ path: '', params: new URLSearchParams() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/project-issue/issue-fields', () => ({ useIssuePeople: () => ({ people: [{ userId: 'user_ben', name: 'Ben', you: false }, { userId: 'user_me', name: 'Mia', you: true }] }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => nav.path,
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
import { decisionHref } from '@/lib/project-decisions/href'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionList } from '@/lib/project-decisions/wire'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { act, cleanup, render, screen, waitFor, within } from '@/test-utils'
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
let hint: (statement: string) => Response
const pages: Record<string, string> = {}

const foldersIn = (decisions: readonly DecisionView[]): DecisionList['folders'] =>
  [...new Set(decisions.flatMap(({ folder }) => folder ?? []))].sort().map((name) => {
    const count = (standing: DecisionView['standing']): number => decisions.filter((one) => one.folder === name && one.standing === standing).length
    return { name, holds: count('confirmed'), unconfirmed: count('unconfirmed'), open: count('open'), replaced: count('replaced'), outdated: count('outdated') }
  })
const ok = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 })
const refuse = (status: number, reason: string): Response => new Response(JSON.stringify({ error: 'x', code: 'CONFLICT', details: { reason } }), { status })
const besides = ({ id, number, statement, folder, appliesTo }: DecisionView): DecisionView['alongside'][number] => ({ decisionId: id, number, statement, folder, appliesTo })
const list = (): DecisionList => ({ decisions: log, nextCursor: null, folders: foldersIn(log), mayRecord: true, leads })
const answered = (after: DecisionView): Response => ok({ answered: [{ decisionId: after.id, decision: after, refused: null }] })

beforeEach(() => {
  nav.params = new URLSearchParams()
  nav.path = '/app/projects/p1/files/decisions'
  window.history.replaceState(null, '', '/app/projects/p1/files/decisions')
  leads = false
  sent = []
  uploads.started = 0
  write = () => ok({ decision: log[0] })
  hint = () => ok({ folder: null, conflicts: [] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (path in pages) return new Response(pages[path])
      if (method === 'GET') return ok(list())
      const one: Sent = { method, path, body: init?.body ? JSON.parse(String(init.body)) : {} }
      if (path.endsWith('/suggestion')) return hint(String(one.body.statement))
      sent.push(one)
      return write(one)
    })
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const open = (): ReturnType<typeof render> =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }}>
      <ProjectSectionFrame projectId="p1" projectName="Wohnbau" decisions>
        <DecisionsPanel projectId="p1" collectionName={undefined} initial={list()} />
      </ProjectSectionFrame>
    </AppConfigProvider>
  )
const show = (opened?: DecisionView): UserEvent => {
  if (opened) nav.path = decisionHref('p1', opened)
  open()
  return userEvent.setup()
}
const choose = async (user: UserEvent, item: string): Promise<void> => {
  await user.click(screen.getByTestId('decision-menu'))
  await user.click(await screen.findByTestId(`decision-menu-${item}`))
}
const press = (user: UserEvent, action: string): Promise<void> => user.click(screen.getByTestId(`decision-page-${action}`))
const statements = (): string[] => screen.queryAllByTestId('decision-state').map((state) => state.previousElementSibling?.textContent ?? '')
const heading = (): HTMLElement => within(screen.getByTestId('decision-page')).getByRole('heading')

describe('folders', () => {
  beforeEach(() => {
    log = [decision(1, 'Zink', { folder: 'Dach' }), waits(2, 'Blech', { folder: 'Dach', waitsForMe: false }), decision(3, 'Eiche', { folder: 'Böden' }), decision(4, 'Baubeginn im Mai')]
  })

  it('shows the folders with what is in them, and below only what lies in none', () => {
    show()
    expect(screen.getAllByTestId('decision-folder').map((one) => one.textContent?.replace(/\s/g, ' '))).toEqual(['Böden1 decision', 'Dach1 holds · 1 not confirmed'])
    expect(statements()).toEqual(['Baubeginn im Mai'])
  })

  it('opens a folder, says so in the address, and goes back', async () => {
    const user = show()
    await user.click(screen.getByRole('button', { name: /Open.*Dach/ }))
    expect(statements()).toEqual(['Zink', 'Blech'])
    expect(screen.getAllByTestId('decision-state')[1]).toHaveTextContent('Not confirmed yet · waits for Anna')
    expect(window.location.pathname).toBe('/app/projects/p1/files/decisions/Dach')
    expect(screen.queryByTestId('decision-folders')).toBeNull()
  })

  it('opens a decision on a page of its own, and goes back to its folder', async () => {
    const user = show()
    await user.click(screen.getByRole('button', { name: /Open.*Dach/ }))
    await user.click(screen.getAllByTestId('decision')[0])
    expect(heading()).toHaveTextContent('Zink')
    expect(statements()).toEqual([])
    expect(window.location.pathname).toBe('/app/projects/p1/files/decisions/Dach/1')
    await user.click(screen.getByRole('button', { name: 'Back to “Dach”' }))
    expect(statements()).toEqual(['Zink', 'Blech'])
    await waitFor(() => expect(screen.getAllByTestId('decision')[0]).toHaveFocus())
  })

  it('opens a link that knows only the id, and one whose folder has another name by now', () => {
    nav.params = new URLSearchParams({ decision: log[2].id })
    const { unmount } = open()
    expect(heading()).toHaveTextContent('Eiche')
    unmount()
    nav.params = new URLSearchParams()
    nav.path = '/app/projects/p1/files/decisions/Parkett/3'
    open()
    expect(heading()).toHaveTextContent('Eiche')
  })

  it('says so when the linked decision is gone', () => {
    nav.path = '/app/projects/p1/files/decisions/Dach/99'
    open()
    expect(screen.getByText(/This decision does not exist any more/)).toBeInTheDocument()
  })

  it('says so when the address names a folder the log does not have', () => {
    nav.path = '/app/projects/p1/files/decisions/Keller'
    open()
    expect(screen.getByText('There is no folder of this name among the decisions.')).toBeInTheDocument()
  })

  it('opens a link to a replaced decision even where nothing else is left in its folder', () => {
    log = [decision(1, 'Linoleum', { folder: 'Böden', standing: 'replaced' })]
    show(log[0])
    expect(heading()).toHaveTextContent('Linoleum')
  })

  it('shows the past in a folder that holds nothing else', () => {
    log = [decision(1, 'Linoleum', { folder: 'Alt', standing: 'replaced' }), decision(2, 'Parkett', { folder: 'Boden' })]
    nav.path = '/app/projects/p1/files/decisions/Alt'
    open()
    expect(screen.getByTestId('decision')).toHaveTextContent('Linoleum')
  })

  it('searches across all folders and names the folder of each hit', async () => {
    const user = show()
    await user.type(screen.getByRole('textbox', { name: 'Search the decisions' }), 'e')
    await waitFor(() => expect(screen.queryByTestId('decision-folders')).toBeNull())
    expect(screen.getAllByTestId('decision-folder-section').map((one) => within(one).getByRole('heading').textContent)).toEqual(['Böden', 'Dach', 'No folder'])
  })

  it('leads from an opened decision back to what a filter found, and from there to all folders', async () => {
    log = [waits(1, 'Zink', { folder: 'Dach', askedName: 'Karim' }), decision(2, 'Eiche', { folder: 'Boden' })]
    const user = show()
    await user.click(document.querySelector('[data-testid=decisions-search] input')!)
    await user.click(await screen.findByText('Not confirmed yet', { selector: '[data-testid=decision-filters] *' }))
    await waitFor(() => expect(statements()).toEqual(['Zink']))
    expect(screen.queryByTestId('decision-filters')).toBeNull()
    await user.click(screen.getByTestId('decision'))
    expect(window.location.pathname).toBe('/app/projects/p1/files/decisions/Dach/1')
    await user.click(screen.getByRole('button', { name: 'Back to what was found' }))
    expect(statements()).toEqual(['Zink'])
    await user.click(screen.getByTestId('decisions-filter-reset'))
    expect(window.location.pathname).toBe('/app/projects/p1/files/decisions')
    expect(screen.getAllByTestId('decision-folder')).toHaveLength(2)
  })

  it('says what else holds for the whole project when somebody searches for one building', async () => {
    log = [decision(1, 'Tor in Lärche', { appliesTo: 'Stadel' }), decision(2, 'Dach in Schiefer'), waits(3, 'Zaun', { waitsForMe: false })]
    const user = show()
    const field = document.querySelector<HTMLInputElement>('[data-testid=decisions-search] input')!
    await user.type(field, 'stadel')
    expect(statements()).toHaveLength(1)
    expect(screen.getByTestId('decisions-whole-project')).toHaveTextContent('One more holds for the whole project')
    await user.click(screen.getByTestId('decisions-whole-project'))
    expect(statements()).toHaveLength(3)
    expect(field).toHaveValue('')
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
    log = [waits(1, 'Attika 1,00 m', { alongside: [besides(holds)] }), holds]
    write = () => answered(log[0])
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(within(screen.getByTestId('decision-already-holds')).getByTestId('decision-answer-replace'))
    await user.click(screen.getByTestId('decision-answer-yes'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 1, answer: 'yes', replaces: [holds.id] })
  })

  it('asks about everything the card lists, also where only the folder is the same', async () => {
    const beech = decision(1, 'Alle Türen im Kindergarten in Buche massiv', { folder: 'Türen' })
    const bar = decision(2, 'Panikstange am Ausgang', { folder: 'Türen' })
    const white = waits(3, 'Innentüren weiß lackiert statt furniert.', { folder: 'Türen', decidedOn: '2026-11-01', alongside: [besides(beech), besides(bar)] })
    const handles = waits(4, 'Beschläge aus Edelstahl', { folder: 'Türen', alongside: [besides(beech), besides(bar)] })
    log = [beech, bar, white, handles]
    write = () => answered(decision(3, white.statement))
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-yes'))
    expect(sent).toEqual([])
    expect(screen.getByTestId('decision-which-holds')).toHaveTextContent('Buche massiv')
    expect(screen.getByTestId('decision-which-holds')).not.toHaveTextContent('Panikstange')
    await user.click(screen.getByTestId('decision-which-both'))
    expect(await screen.findByRole('heading', { name: handles.statement })).toBeInTheDocument()
    await user.click(screen.getByTestId('decision-answer-yes'))
    expect(screen.getByTestId('decision-which-holds')).toHaveTextContent('Panikstange')
    await user.click(screen.getByTestId('decision-which-both'))
    await waitFor(() => expect(sent).toHaveLength(2))
  })

  it('lists once it asks also what the card lists only for its folder', async () => {
    const boiler = decision(1, 'Gaskessel bleibt.', { folder: 'Heizung' })
    const brook = decision(2, 'Mühlbach bleibt offen.', { folder: 'Außenraum' })
    log = [boiler, brook, waits(3, 'Wärmepumpe aus dem Mühlbach', { folder: 'Heizung', alongside: [besides(boiler), besides(brook)] })]
    write = () => answered(decision(3, 'Wärmepumpe aus dem Mühlbach', { folder: 'Heizung' }))
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-yes'))
    expect(screen.getByTestId('decision-which-holds')).toHaveTextContent('Mühlbach bleibt offen.')
    await user.click(within(within(screen.getByTestId('decision-which-holds')).getByText('Gaskessel bleibt.').closest('li')!).getByTestId('decision-which-replaces'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toMatchObject({ answer: 'yes', replaces: [boiler.id] })
  })

  it('says who had decided what gives way', async () => {
    const rubber = decision(1, 'Kautschuk im Kindergarten', { decidedByName: 'Gemeinderat' })
    log = [rubber, waits(2, 'Korkboden', { replaces: [linkTo(rubber)] })]
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    expect(screen.getByTestId('decision-answer-replaces')).toHaveTextContent('Replaces “Kautschuk im Kindergarten”, decided by Gemeinderat')
  })

  it('asks before two sentences about the same matter hold, and takes either answer', async () => {
    const steel = waits(1, 'Schneefang aus Stahl statt Rundholz')
    const wood = decision(2, 'Schneefang als Rundholz')
    log = [steel, wood, decision(3, 'Dach in Blech')]
    write = () => answered(decision(1, steel.statement, { revision: 2, may: { takeBack: true } }))
    const user = show()
    for (const [press, replaces] of [
      ['decision-which-both', { beside: [wood.id] }],
      ['decision-which-replaces', { replaces: [wood.id] }],
    ] as const) {
      sent = []
      await user.click(screen.getByTestId('decisions-waiting'))
      await user.click(screen.getByTestId('decision-answer-yes'))
      expect(sent).toEqual([])
      expect(screen.getByTestId('decision-which-holds')).toHaveTextContent('Schneefang als Rundholz')
      expect(screen.getByTestId('decision-which-holds')).not.toHaveTextContent('Blech')
      await user.click(screen.getByTestId(press))
      await waitFor(() => expect(sent).toHaveLength(1))
      expect(sent[0].body.answers?.[0]).toEqual({ decisionId: steel.id, revision: 1, answer: 'yes', ...replaces })
      await waitFor(() => expect(screen.queryByTestId('decision-answer')).toBeNull())
    }
    expect(toast.success).toHaveBeenLastCalledWith('Confirmed.', { action: { label: 'Take back', onClick: expect.any(Function) } })
  })

  it('says of whom an unconfirmed one tells, and offers the answer only to whom it waits for', async () => {
    const claim = { askedUserId: 'user_ben', askedName: 'Ben', decidedByUserId: 'user_ben', decidedByName: 'Ben', createdByName: 'Mia', decidedOn: null }
    log = [waits(1, 'Fliesen hell', { ...claim, waitsForMe: false })]
    show(log[0])
    expect(screen.getByTestId('decision-told')).toHaveTextContent(/Mia wrote down on .* that Ben decided this\. Waits for Ben\./)
    expect(screen.queryByTestId('decision-page-yes')).toBeNull()
  })

  it('takes the yes on the page of the decision', async () => {
    const [gone, holds] = [decision(2, 'Kies', { standing: 'replaced' }), decision(3, 'Gründach')]
    log = [waits(1, 'Fliesen hell', { replaces: [linkTo(gone, false), linkTo(holds)] }), gone, holds]
    write = () => answered(log[0])
    const user = show(log[0])
    expect(screen.getByTestId('decision-around')).not.toHaveTextContent('Kies')
    await press(user, 'yes')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 1, answer: 'yes', replaces: [holds.id] })
    expect(screen.queryByTestId('decision-answer')).toBeNull()
  })

  it('sends a double click on the page once', async () => {
    log = [waits(1, 'Zink')]
    write = () => {
      log = [decision(1, 'Zink')]
      return answered(log[0])
    }
    const user = show(log[0])
    await user.dblClick(screen.getByTestId('decision-page-yes'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce())
    expect(sent).toHaveLength(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('holds the press on one decision only, so the next one can be answered meanwhile', async () => {
    log = [waits(1, 'Zink'), waits(2, 'Eiche')]
    let arrive = (): void => {}
    const slow = new Promise<void>((done) => (arrive = done))
    const quick = fetch
    write = ({ body }) => answered(log.find(({ id }) => id === body.answers?.[0].decisionId)!)
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (!init?.method || init.method === 'GET') await slow
      return quick(path, init)
    })
    const user = show(log[0])
    await press(user, 'yes')
    expect(screen.getByTestId('decision-page-yes')).toHaveTextContent('Saving')
    expect(screen.getByTestId('decision-page-wrong')).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Back to “Decisions”' }))
    await user.click(screen.getAllByTestId('decision')[1])
    await press(user, 'yes')
    await waitFor(() => expect(sent.map(({ body }) => body.answers?.[0].decisionId)).toEqual(log.map(({ id }) => id)))
    arrive()
    await waitFor(() => expect(screen.getByTestId('decision-page-yes')).not.toHaveAttribute('aria-disabled'))
  })

  it('asks on the page too what becomes of the one that holds', async () => {
    const wood = decision(2, 'Schneefang als Rundholz')
    log = [waits(1, 'Schneefang aus Stahl statt Rundholz'), wood]
    write = () => answered(log[0])
    const user = show(log[0])
    await press(user, 'yes')
    expect(sent).toEqual([])
    await user.click(await screen.findByTestId('decision-which-replaces'))
    await waitFor(() => expect(sent[0]?.body.answers?.[0]).toMatchObject({ answer: 'yes', replaces: [wood.id] }))
  })

  it('keeps what the person chose to replace when they correct the wording', async () => {
    const holds = decision(2, 'Attika 1,10 m')
    log = [waits(1, 'Attika 1,00 m', { alongside: [besides(holds)] }), holds]
    write = () => answered(log[0])
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-replace'))
    await user.click(screen.getByTestId('decision-answer-wrong'))
    expect(screen.getByTestId('decision-otherwise-holds')).toHaveTextContent(/It holds right away\. .*Attika 1,10 m/)
    await user.type(screen.getByTestId('decision-statement-edit'), ' roh')
    await user.click(screen.getByTestId('decision-otherwise-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 1, answer: 'yes', replaces: [holds.id], statement: 'Attika 1,00 m roh' })
  })

  it('says that both hold once somebody else has to be asked', async () => {
    const holds = decision(2, 'Attika 1,10 m')
    log = [waits(1, 'Attika 1,00 m', { alongside: [besides(holds)] }), holds]
    write = () => answered(log[0])
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-replace'))
    await user.click(screen.getByTestId('decision-answer-wrong'))
    await user.click(screen.getByTestId('decision-decider'))
    await user.click(await screen.findByRole('option', { name: 'Ben' }))
    expect(screen.getByTestId('decision-otherwise-holds')).toHaveTextContent(/Ben.*The earlier one goes on holding beside it\./)
    await user.click(screen.getByTestId('decision-otherwise-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 1, answer: 'someone_else', decidedByUserId: 'user_ben' })
  })

  it('replaces along with the answer of a lead who names a client', async () => {
    leads = true
    const wood = decision(2, 'Schneefang als Rundholz')
    log = [waits(1, 'Schneefang aus Stahl statt Rundholz'), wood, decision(3, 'Tor', { decidedByUserId: null, decidedByName: 'Fam. Steindl' })]
    write = () => answered(log[0])
    const user = show(log[0])
    await press(user, 'wrong')
    await user.click(screen.getByTestId('decision-decider'))
    await user.click(await screen.findByRole('option', { name: 'Fam. Steindl' }))
    await user.click(screen.getByTestId('decision-otherwise-save'))
    expect(sent).toEqual([])
    await user.click(await screen.findByTestId('decision-which-replaces'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers?.[0]).toEqual({ decisionId: log[0].id, revision: 1, answer: 'someone_else', decidedByName: 'Fam. Steindl', replaces: [wood.id] })
  })

  it('lets go of an earlier one that was replaced meanwhile', async () => {
    const holds = decision(2, 'Attika 1,10 m')
    const asked = waits(1, 'Attika 1,00 m', { alongside: [besides(holds)] })
    log = [asked, holds]
    write = ({ body }) => (body.answers?.[0].replaces ? refuse(422, 'nothing-to-replace') : answered(asked))
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-replace'))
    log = [{ ...asked, alongside: [] }, decision(2, 'Attika 1,10 m', { standing: 'replaced' })]
    await user.click(screen.getByTestId('decision-answer-yes'))
    await waitFor(() => expect(screen.queryByTestId('decision-already-holds')).toBeNull())
    await user.click(screen.getByTestId('decision-answer-yes'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1].body.answers?.[0]).toEqual({ decisionId: asked.id, revision: 1, answer: 'yes' })
  })

  it('ends what was so once with one press, goes on, and offers to say what holds now', async () => {
    const still = decision(3, 'Gipsdecke', { folder: 'Decken' })
    const once = waits(1, 'Holzwolldecke', { folder: 'Decken', appliesTo: 'Haus B', replaces: [linkTo(still)] })
    log = [once, waits(2, 'Zink'), still]
    write = () => answered(decision(1, once.statement, { folder: 'Decken', appliesTo: 'Haus B', standing: 'outdated', revision: 2 }))
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-wrong'))
    await user.click(screen.getByTestId('decision-answer-outdated'))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Zink' })).toBeInTheDocument())
    expect(sent.map(({ body }) => body.answers)).toEqual([[{ decisionId: once.id, revision: 1, answer: 'outdated' }]])
    await user.keyboard('{Escape}')
    expect(toast.success).toHaveBeenCalledWith('“Holzwolldecke” no longer holds.', { description: 'Still holds: “Gipsdecke”.', action: { label: 'What holds now?', onClick: expect.any(Function) } })
  })

  it('ends the queue with what now holds side by side in the folders that changed', async () => {
    const gas = decision(1, 'Gaskessel bleibt.', { folder: 'Heizung', may: { outdate: true } })
    const pump = waits(2, 'Wärmepumpe aus dem Mühlbach', { folder: 'Heizung' })
    log = [gas, pump, waits(3, 'Zink', { folder: 'Dach' }), decision(4, 'Eiche', { folder: 'Böden' })]
    write = () => {
      log = log.map((one) => (one.id === pump.id ? decision(2, pump.statement, { folder: 'Heizung', revision: 2, may: { takeBack: true, outdate: true } }) : one))
      return answered(log[1])
    }
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    await user.click(screen.getByTestId('decision-answer-yes'))
    await user.click(screen.getByTestId('decision-which-both'))
    await user.click(await screen.findByTestId('decision-answer-later'))
    const end = await screen.findByTestId('decision-after-answers')
    expect(end).toHaveTextContent('1 answered')
    expect(end).toHaveTextContent('1 still waits.')
    const folder = await within(end).findByTestId('decision-after-folder')
    expect(within(folder).getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual(['Gaskessel bleibt.End', 'Wärmepumpe aus dem Mühlbachnew'])
    await user.click(within(folder).getByTestId('decision-after-end'))
    expect(screen.getByTestId('decision-end')).toHaveTextContent('Gaskessel bleibt.')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([{ held: true }, { held: false }])('says on the page of one that no longer holds what does, in the same place, and is not asked about the rest of the folder (held: $held)', async ({ held }) => {
    log = [decision(1, 'Holzwolldecke', { folder: 'Decken', appliesTo: 'Haus B', standing: 'outdated', confirmedByUserId: held ? 'someone' : null }), decision(3, 'Übergabe im März', { folder: 'Decken', appliesTo: 'Haus B' })]
    write = () => ok({ decision: decision(2, 'Gipsdecke', { folder: 'Decken' }) })
    const user = show(log[0])
    expect(screen.getByTestId('decision-standing')).toHaveTextContent('No longer holds')
    await press(user, 'instead')
    await user.type(await screen.findByTestId('decision-statement'), 'Gipsdecke{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toEqual({ newDecisionId: expect.any(String), statement: 'Gipsdecke', decidedByUserId: 'me', folder: 'Decken', appliesTo: 'Haus B', ...(held && { replaces: [log[0].id] }) })
  })

  it('gives the focus back to what opened a window', async () => {
    log = [waits(1, 'Zink')]
    const user = show()
    expect(screen.getByTestId('decision-new')).toHaveClass('h-8')
    for (const [opener, dialog, first] of [
      ['decisions-waiting', 'decision-answer', () => screen.getByRole('heading', { name: 'Zink' })],
      ['decision-new', 'decision-record', () => screen.getByTestId('decision-statement')],
    ] as const) {
      await user.click(screen.getByTestId(opener))
      await waitFor(() => expect(first()).toHaveFocus())
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByTestId(dialog)).toBeNull())
      expect(screen.getByTestId(opener)).toHaveFocus()
    }
  })

  it('offers no replacing where the earlier one holds for more', async () => {
    log = [waits(1, 'Attika 1,00 m', { appliesTo: 'Haus B', alongside: [{ decisionId: 'x', number: 2, statement: 'Attika 1,10 m', folder: null, appliesTo: null }] })]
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
    await press(user, 'wrong')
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
    await press(user, 'change')
    await user.click(screen.getByTestId('decision-changing-right'))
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
    await press(user, 'change')
    await user.click(screen.getByTestId('decision-changing-right'))
    await user.click(screen.getByTestId('decision-changes'))
    await user.click(await screen.findByRole('option', { name: 'Teppich' }))
    log = [decision(1, 'Parkett', { may, revision: 2, replaces: [linkTo(first)] }), first, second]
    await user.click(screen.getByTestId('decision-correct-save'))
    await waitFor(() => expect(screen.getByTestId('decision-changes')).toHaveTextContent('Fliesen'))
    expect(screen.getByTestId('decision-correct-save')).toBeDisabled()
  })

  it('gives up the earlier one before it holds for a part only', async () => {
    const earlier = decision(2, 'Geländer Glas')
    log = [waits(1, 'Geländer Stahl', { replaces: [linkTo(earlier)], may: { correct: true, replace: true } }), earlier, decision(3, 'Tor', { appliesTo: 'Haus B' })]
    write = ({ method }) => ok({ decision: { ...log[0], revision: method === 'PATCH' ? 3 : 2 } })
    const user = show(log[0])
    await choose(user, 'change')
    await user.click(screen.getByTestId('decision-changes'))
    await user.click(await screen.findByRole('option', { name: 'nothing' }))
    await user.click(screen.getByTestId('decision-part'))
    await user.click(await screen.findByRole('option', { name: 'Haus B' }))
    await user.click(screen.getByTestId('decision-correct-save'))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent.map(({ body }) => body)).toEqual([
      { revision: 1, replaces: [] },
      { revision: 2, appliesTo: 'Haus B' },
    ])
  })
})

it('records one sentence in the opened folder, with nothing else to fill in', async () => {
  log = [decision(1, 'Zink', { folder: 'Dach' })]
  const saved = decision(2, 'Rinne außen', { folder: 'Dach' })
  write = () => ok({ decision: saved })
  const user = show()
  await user.click(screen.getByRole('button', { name: /Open.*Dach/ }))
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Rinne außen{Enter}')
  await user.click(await screen.findByTestId('decision-which-both'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toEqual({ newDecisionId: expect.any(String), statement: 'Rinne außen', decidedByUserId: 'me', folder: 'Dach', beside: [log[0].id] })
})

it('does not take the folder from the decision that is open, but from the one it replaces, with its part', async () => {
  const floor = decision(1, 'Boden Haupthaus Lärche geölt', { folder: 'Böden', appliesTo: 'Haupthaus' })
  log = [floor, decision(2, 'Zink', { folder: 'Dach' }), decision(3, 'Tor', { appliesTo: 'Stadel' })]
  write = () => ok({ decision: decision(4, 'Boden Haupthaus Eiche geölt') })
  const user = show(log[1])
  await user.click(screen.getByTestId('decision-new'))
  expect(screen.getByTestId('decision-folder-choice')).toHaveTextContent('none')
  await user.type(screen.getByTestId('decision-statement'), 'Boden Haupthaus Eiche geölt')
  await user.click(await screen.findByTestId('decision-answer-replace'))
  expect(screen.getByTestId('decision-folder-choice')).toHaveTextContent('Böden')
  expect(screen.getByTestId('decision-part')).toHaveTextContent('Haupthaus')
  await user.click(screen.getByTestId('decision-answer-replace'))
  expect(screen.getByTestId('decision-folder-choice')).toHaveTextContent('none')
  await user.click(screen.getByTestId('decision-folder-choice'))
  await user.click(await screen.findByRole('option', { name: 'Dach' }))
  const offered = screen.getAllByRole('listitem').find(({ textContent }) => textContent?.includes('Lärche'))!
  await user.click(within(offered).getByTestId('decision-answer-replace'))
  await user.click(screen.getByTestId('decision-record-save'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toMatchObject({ folder: 'Dach', appliesTo: 'Haupthaus', replaces: [floor.id] })
})

it('ends one that holds without a new sentence, names what took its place, and takes that back', async () => {
  const [gas, pump] = [decision(1, 'Gaskessel bleibt.', { folder: 'Heizung', may: { outdate: true, sort: true } }), decision(2, 'Wärmepumpe aus dem Mühlbach', { folder: 'Heizung' })]
  log = [gas, pump]
  write = () => answered(decision(1, gas.statement, { folder: 'Heizung', standing: 'outdated', revision: 2, may: { takeBack: true } }))
  const user = show(gas)
  for (const instead of [null, pump]) {
    sent = []
    await press(user, 'change')
    await user.click(screen.getByTestId('decision-changing-over'))
    if (instead) {
      await user.click(screen.getByTestId('decision-changes'))
      await user.click(await screen.findByRole('option', { name: instead.statement }))
    }
    await user.click(screen.getByTestId('decision-end-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers).toEqual([{ decisionId: gas.id, revision: 1, answer: 'outdated', ...(instead && { replacedBy: instead.id }) }])
    await waitFor(() => expect(screen.queryByTestId('decision-end')).toBeNull())
  }
  expect(toast.success).toHaveBeenCalledWith('“Gaskessel bleibt.” no longer holds.', { action: { label: 'Take back', onClick: expect.any(Function) } })
})

it('tells whoever cannot end one who can, instead of leaving the choice out', async () => {
  log = [decision(1, 'Besucher gehen hinten hinein.', { confirmedByName: 'Julian Thaler', may: { sort: true } })]
  const user = show(log[0])
  await press(user, 'change')
  expect(screen.queryByTestId('decision-changing-over')).toBeNull()
  expect(screen.getByTestId('decision-changing-over-not-mine')).toHaveTextContent('It no longer holdsJulian Thaler or the project lead can note that. Until then it goes on holding.')
})

const over = (said: Partial<NonNullable<DecisionView['saidOver']>> = {}): DecisionView['saidOver'] => ({ byName: 'Lena', askedName: 'Julian Thaler', at: '2026-12-20T10:00:00.000Z', note: null, ...said })

it('lets whoever cannot end one ask the person who can', async () => {
  log = [decision(1, 'Besucher gehen hinten hinein.', { confirmedByName: 'Vera Holm', asksIfOver: 'Julian Thaler', internal: true, readByNames: [], may: { sort: true, sayOver: true } })]
  write = () => answered({ ...log[0], saidOver: over({ byName: 'Mia' }) })
  const user = show(log[0])
  await press(user, 'change')
  expect(screen.getByTestId('decision-changing-say-over')).toHaveTextContent('It no longer holdsYou let Julian Thaler know. Until then it goes on holding.')
  await user.click(screen.getByTestId('decision-changing-say-over'))
  expect(screen.getByTestId('decision-say-over')).toHaveTextContent('Julian Thaler is asked. Until then it goes on holding. It is internal. Julian Thaler then reads it until they have answered.')
  await user.type(screen.getByTestId('decision-say-over-note'), 'Seit dem Umbau vorne.')
  await user.click(screen.getByTestId('decision-say-over-save'))
  await waitFor(() => expect(sent[0]?.body.answers).toEqual([{ decisionId: log[0].id, revision: 1, answer: 'says_over', note: 'Seit dem Umbau vorne.' }]))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Julian Thaler was asked.'))
})

it('says on one that holds who thinks otherwise and who is asked', async () => {
  log = [decision(1, 'Besucher gehen hinten hinein.', { saidOver: over({ note: 'Seit dem Umbau vorne.' }), confirmedByName: 'Julian Thaler', may: { sort: true } })]
  const user = show(log[0])
  expect(screen.getByTestId('decision-page')).toHaveTextContent('“Seit dem Umbau vorne.”')
  expect(screen.getByTestId('decision-page')).toHaveTextContent('Waits for Julian Thaler.')
  expect(screen.queryByTestId('decision-page-stillHolds')).toBeNull()
  await press(user, 'change')
  expect(screen.getByTestId('decision-changing-over-not-mine')).toHaveTextContent('Lena has asked Julian Thaler already.')
})

it('asks the person told among the waiting ones whether it still holds', async () => {
  const doors = decision(1, 'Besucher gehen hinten hinein.', { saidOver: over({ note: 'Seit dem Umbau vorne.' }), waitsForMe: true, may: { outdate: true, stillHolds: true } })
  for (const [button, answer] of [['decision-answer-still-holds', 'still_holds'], ['decision-answer-over', 'outdated']]) {
    log = [doors]
    sent = []
    write = () => answered({ ...doors, saidOver: null, waitsForMe: false, standing: answer === 'outdated' ? 'outdated' : 'confirmed', may: { ...doors.may, takeBack: true } })
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    expect(screen.getByTestId('decision-still-holds')).toHaveTextContent('Seit dem Umbau vorne.')
    await user.click(screen.getByTestId(button))
    await waitFor(() => expect(sent[0]?.body.answers).toEqual([{ decisionId: doors.id, revision: 1, answer }]))
    cleanup()
  }
})

it('answers on the page of one that somebody says is over', async () => {
  log = [decision(1, 'Besucher gehen hinten hinein.', { saidOver: over(), waitsForMe: true, may: { outdate: true, stillHolds: true } })]
  write = () => answered({ ...log[0], saidOver: null })
  const user = show(log[0])
  expect(screen.getByTestId('decision-page-end')).toBeInTheDocument()
  await press(user, 'stillHolds')
  await waitFor(() => expect(sent[0]?.body.answers).toEqual([{ decisionId: log[0].id, revision: 1, answer: 'still_holds' }]))
})

it('names a decision and its exception on both pages', () => {
  const stone = decision(1, 'Alle Böden in Stein.')
  const wood = decision(2, 'Büro in Eiche.', { beside: [linkTo(stone)], alongside: [besides(stone)] })
  for (const [one, other] of [[{ ...stone, beside: [linkTo(wood)] }, wood], [wood, stone]]) {
    log = [one, other]
    show(one)
    expect(screen.getByTestId('decision-around')).toHaveTextContent(`Holds beside it${other.statement}`)
    expect(within(screen.getByTestId('decision-around')).getAllByTestId('decision-page-link')).toHaveLength(1)
    cleanup()
  }
})

it('names on one that holds what waits beside it', () => {
  const rubber = decision(1, 'Kautschuk in allen Gängen.', { folder: 'Böden' })
  log = [rubber, waits(2, 'Gehbereich in Terrazzo.', { folder: 'Böden', alongside: [besides(rubber)] })]
  show(rubber)
  expect(screen.getByTestId('decision-around')).toHaveTextContent('Not confirmed yet beside itGehbereich in Terrazzo.')
})

it('says on one that was ended what holds instead, and then asks for no new sentence', () => {
  const pump = decision(2, 'Wärmepumpe')
  const oil = decision(3, 'Ölkessel', { standing: 'replaced' })
  log = [decision(1, 'Gaskessel', { standing: 'outdated', nowHolds: [linkTo(pump)], replaces: [linkTo(oil)], may: { takeBack: true } }), pump, oil]
  show(log[0])
  expect(screen.getByTestId('decision-around')).toHaveTextContent('Replaces')
  expect(screen.getByTestId('decision-around')).toHaveTextContent('Wärmepumpe')
  expect(screen.queryByTestId('decision-page-instead')).toBeNull()
  expect(screen.getByTestId('decision-page-holdsAgain')).toHaveTextContent('It holds after all')
})

it('shows with a filter how many of these no longer hold', async () => {
  log = [decision(1, 'Kalkputz', { decidedByName: 'Frau Eder' }), decision(2, 'Blaue Läden', { decidedByName: 'Frau Eder', standing: 'replaced' }), decision(3, 'Zink')]
  const user = show()
  await user.click(document.querySelector('[data-testid=decisions-search] input')!)
  await user.click(within(screen.getByTestId('decision-filter-decider')).getByText('Frau Eder'))
  expect(statements()).toEqual(['Kalkputz'])
  await user.click(screen.getByTestId('decisions-filter-over'))
  expect(statements()).toEqual(['Blaue Läden'])
  expect(screen.queryByTestId('decisions-filter-over')).toBeNull()
})

it('lets both hold when the new sentence is about a part only', async () => {
  const earlier = decision(1, 'Attika 1,10 m', { folder: 'Dach' })
  log = [earlier, decision(2, 'Tor', { appliesTo: 'Haus B' })]
  write = () => ok({ decision: decision(3, 'Attika 1,00 m', { folder: 'Dach', appliesTo: 'Haus B' }) })
  const user = show(earlier)
  await press(user, 'change')
  expect(screen.getByTestId('decision-statement')).toHaveValue('Attika 1,10 m')
  await user.clear(screen.getByTestId('decision-statement'))
  await user.type(screen.getByTestId('decision-statement'), 'Attika 1,00 m')
  await user.click(screen.getByTestId('decision-part'))
  await user.click(await screen.findByRole('option', { name: 'Haus B' }))
  expect(screen.getByTestId('decision-will-hold')).toHaveTextContent('The earlier one goes on holding beside it.')
  await user.click(screen.getByTestId('decision-record-save'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toEqual({ newDecisionId: expect.any(String), statement: 'Attika 1,00 m', folder: 'Dach', appliesTo: 'Haus B' })
})

it('offers a changed page as it was attached and as it is today', async () => {
  const source = { id: 's1', label: null, quote: null, documentName: 'Protokoll 3', documentId: 'doc1', kind: 'page' as const, state: 'changed' as const, changedAt: '2026-12-25T10:00:00.000Z', versionId: 'v1', addedByName: 'Anna', addedAt: '2026-12-01T10:00:00.000Z', mayTakeOff: false }
  log = [decision(1, '25 Haken je Klasse', { sources: [source] })]
  const user = show(log[0])
  const today = new URL(screen.getByRole('link', { name: /today, changed on/ }).getAttribute('href') ?? '', 'https://x.at')
  expect([today.pathname, today.searchParams.get('doc'), today.searchParams.get('back')]).toEqual(['/app/projects/p1/files', 'doc1', '/app/projects/p1/files/decisions/1'])
  pages['/api/documents/doc1/versions/v1/content'] = '## Haken\n\n25 je Klasse'
  await user.click(screen.getByRole('button', { name: 'as attached' }))
  expect(await screen.findByRole('heading', { name: 'Haken' })).toBeInTheDocument()
})

it('looks for what already holds in the chosen folder too, and says which folder that is', async () => {
  log = [decision(1, 'Raffstores außen, elektrisch.', { folder: 'Fenster' }), decision(2, 'Parkett Eiche', { folder: 'Böden' })]
  const user = show()
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Beschattung innen mit Jalousien')
  expect(screen.queryByTestId('decision-already-holds')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: 'Folder' }))
  await user.click(screen.getByRole('option', { name: 'Fenster' }))
  expect(await screen.findByTestId('decision-already-holds')).toHaveTextContent('Raffstores außen')
  expect(screen.getByTestId('decision-already-holds')).not.toHaveTextContent('Parkett')
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('In “Fenster”')
})

it('tells everybody what holds until an unconfirmed one is confirmed', async () => {
  const low = decision(1, 'Zaun 1,20 m')
  const beside = { decisionId: low.id, number: 1, statement: low.statement, folder: null, appliesTo: null }
  log = [low, waits(2, 'Zaun 1,50 m', { waitsForMe: false, alongside: [beside] }), waits(3, 'Zaun 1,60 m', { waitsForMe: false, replaces: [linkTo(low)] }), waits(4, 'Zaun 1,70 m', { waitsForMe: false, replaces: [linkTo(low, false)], alongside: [beside] })]
  const user = show()
  for (const [at, told] of [[/1,50 m/, 'This holds todayZaun 1,20 m'], [/1,60 m/, 'Until thenZaun 1,20 m'], [/1,70 m/, 'This holds todayZaun 1,20 m']] as const) {
    await user.click(screen.getByRole('link', { name: at }))
    expect(screen.getByTestId('decision-around')).toHaveTextContent(told)
    await user.click(screen.getByRole('button', { name: 'Back to “Decisions”' }))
  }
})

it('says of an open question who asked', () => {
  log = [decision(1, 'Welche Fliesen?', { standing: 'open', decidedByName: null, createdByName: 'Leon' })]
  show()
  expect(screen.getByTestId('decision')).toHaveTextContent('Asked by Leon')
})

it('says what already holds while a new sentence is written, and replaces it', async () => {
  const fence = decision(1, 'Zaun Pausenhof 1,20 m', { folder: 'Garten' })
  log = [fence, decision(2, 'Heizung Pellets', { folder: 'Garten' })]
  write = () => ok({ decision: decision(3, 'Zaun Pausenhof 1,40 m', { folder: 'Garten' }) })
  const user = show()
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Zaun Pausenhof 1,40 m')
  const holds = await screen.findByTestId('decision-already-holds')
  expect(holds).toHaveTextContent('Zaun Pausenhof 1,20 m')
  expect(holds).not.toHaveTextContent('Heizung')
  await user.click(within(holds).getByTestId('decision-answer-replace'))
  await user.click(screen.getByTestId('decision-record-save'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toEqual({ newDecisionId: expect.any(String), statement: 'Zaun Pausenhof 1,40 m', decidedByUserId: 'me', folder: 'Garten', replaces: [fence.id] })
})

describe('a hint while a sentence is written', () => {
  const heatPump = decision(1, 'Heizung über Wärmepumpe', { folder: 'Haustechnik' })
  const type = async (sentence: string): Promise<UserEvent> => {
    const user = show()
    await user.click(screen.getByTestId('decision-new'))
    await user.type(screen.getByTestId('decision-statement'), sentence)
    return user
  }
  beforeEach(() => {
    log = [heatPump, decision(2, 'Eiche', { folder: 'Böden' }), decision(4, 'Lüftungsgerät im Keller', { folder: 'Haustechnik' })]
    write = () => ok({ decision: decision(3, 'Wir gehen auf Fernwärme') })
  })

  it('offers a folder, and what can no longer hold though no word is the same', async () => {
    hint = (statement) => ok(statement === 'Wir gehen auf Fernwärme' ? { folder: 'Haustechnik', conflicts: [heatPump.id] } : { folder: null, conflicts: [] })
    const user = await type('Wir gehen auf Fernwärme')
    await user.click(await screen.findByTestId('decision-folder-suggested', {}, { timeout: 3000 }))
    expect(screen.queryByTestId('decision-folder-suggested')).toBeNull()
    expect(screen.getByTestId('decision-already-holds')).toHaveTextContent('Heizung über Wärmepumpe')
    expect(screen.getByTestId('decision-already-holds')).not.toHaveTextContent('Lüftungsgerät')
    await user.click(screen.getByTestId('decision-record-save'))
    await user.click(screen.getByTestId('decision-which-both'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).toMatchObject({ folder: 'Haustechnik', beside: [heatPump.id] })
  })

  it('changes nothing by itself: saved without a press, the sentence lies in no folder', async () => {
    hint = () => ok({ folder: 'Haustechnik', conflicts: [] })
    const user = await type('Wir gehen auf Fernwärme')
    await screen.findByTestId('decision-folder-suggested', {}, { timeout: 3000 })
    await user.click(screen.getByTestId('decision-record-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body).not.toHaveProperty('folder')
  })

  it('goes away with the sentence it was for, and nobody misses it where no model answers', async () => {
    hint = () => ok({ folder: 'Haustechnik', conflicts: [heatPump.id] })
    const user = await type('Wir gehen auf Fernwärme')
    await screen.findByTestId('decision-folder-suggested', {}, { timeout: 3000 })
    hint = () => refuse(429, 'slow')
    await user.type(screen.getByTestId('decision-statement'), ' ab Mai')
    await waitFor(() => expect(screen.queryByTestId('decision-folder-suggested')).toBeNull())
    expect(screen.queryByTestId('decision-already-holds')).toBeNull()
    await user.click(screen.getByTestId('decision-record-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
  })

  it('shows no model an internal sentence', async () => {
    const asked = vi.fn(() => ok({ folder: 'Haustechnik', conflicts: [] }))
    hint = asked
    const user = show()
    await user.click(screen.getByTestId('decision-new'))
    await user.click(screen.getByTestId('decision-more'))
    await user.click(screen.getByTestId('decision-internal'))
    await user.type(screen.getByTestId('decision-statement'), 'Preisgrenze Fernwärme 40.000 Euro')
    await act(() => new Promise((passed) => setTimeout(passed, 900)))
    expect(asked).not.toHaveBeenCalled()
  })
})

it('leaves open who decided the change of somebody else’s decision', async () => {
  log = [decision(1, 'Zaun 1,20 m', { decidedByUserId: 'user_ben', decidedByName: 'Ben' })]
  const user = show(log[0])
  await press(user, 'change')
  expect(screen.getByTestId('decision-will-hold')).toHaveTextContent('It holds once the project lead agrees.')
})

it('tells who asked the question a decision answers', () => {
  log = [decision(1, 'Zink', { question: 'Welches Blech?', questionByName: 'Ben', questionAt: '2026-11-03T10:00:00.000Z' })]
  show(log[0])
  expect(screen.getByTestId('decision-told')).toHaveTextContent(/Answers “Welches Blech\?”, asked by Ben on .*2026/)
})

it('asks what becomes of the one that holds before a new sentence stands beside it', async () => {
  const may = decision(1, 'Eröffnung am 1. Mai 2027')
  log = [may]
  write = () => ok({ decision: decision(2, 'Eröffnung am 1. Juni 2027') })
  const user = show()
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Eröffnung am 1. Juni 2027{Enter}')
  expect(sent).toEqual([])
  await user.click(screen.getByTestId('decision-which-both'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).not.toHaveProperty('replaces')
})

it('starts a change of my own decision with me as the one who decided', async () => {
  log = [decision(1, 'Zaun 1,20 m', { decidedByUserId: 'user_me', decidedByName: 'Mia' })]
  write = () => ok({ decision: log[0] })
  const user = show(log[0])
  await press(user, 'change')
  expect(screen.getByTestId('decision-record-save')).toBeDisabled()
  await waitFor(() => expect(screen.getByTestId('decision-will-hold')).toHaveTextContent('It holds right away.'))
  await user.type(screen.getByTestId('decision-statement'), ' hoch')
  await user.click(screen.getByTestId('decision-record-save'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toMatchObject({ statement: 'Zaun 1,20 m hoch', decidedByUserId: 'me', replaces: [log[0].id] })
})

it('names who reads an internal decision', () => {
  log = [decision(1, 'Nachlass 3 %', { internal: true, readByNames: ['Renate', 'Karim'] })]
  show(log[0])
  expect(screen.getByTestId('decision-told')).toHaveTextContent('Only Renate and Karim read this.')
})

it('takes a confirmation back and says that it waits again', async () => {
  log = [decision(1, 'Zink', { revision: 3, may: { takeBack: true } })]
  write = () => answered(waits(1, 'Zink', { revision: 4 }))
  const user = show(log[0])
  await choose(user, 'takeBack')
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The confirmation is taken back. It waits for an answer again.'))
  expect(sent[0].body.answers).toEqual([{ decisionId: log[0].id, revision: 3, answer: 'take_back' }])
})

it('says what holds again, and stays on the page', async () => {
  const link = (one: DecisionView, confirmed: boolean) => ({ decisionId: one.id, number: one.number, statement: one.statement, confirmed, holds: confirmed })
  const slate = decision(1, 'Schiefer', { folder: 'Dach' })
  const zinc = decision(2, 'Zink', { folder: 'Dach', may: { takeBack: true } })
  const other = decision(3, 'Attika', { folder: 'Dach' })
  log = [{ ...zinc, replaces: [link(slate, true)] }, { ...slate, standing: 'replaced', replacedBy: [link(zinc, true)] }, other]
  write = () => {
    log = [slate, other, waits(2, 'Zink', { folder: 'Dach', revision: 2, replaces: [link(slate, true)] })]
    return answered(log[2])
  }
  const user = show(zinc)
  await choose(user, 'takeBack')
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The confirmation is taken back. “Schiefer” holds again.'))
  await waitFor(() => expect(screen.getByTestId('decision-told')).toHaveTextContent('Waits for'))
  expect(heading()).toHaveTextContent('Zink')
})

it.each([
  { standing: 'confirmed', said: '“Holzzaun” holds again.' },
  { standing: 'replaced', said: '“Holzzaun” stays replaced. Something else was recorded since.' },
] as const)('says after undoing an end how it stands now: $standing', async ({ standing, said }) => {
  const fence = decision(1, 'Holzzaun', { standing: 'outdated', may: { takeBack: true } })
  log = [fence]
  write = () => answered({ ...fence, standing })
  const user = show(fence)
  await press(user, 'holdsAgain')
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith(said))
})

it('says who reads an internal decision once it is passed on, and leaves it', async () => {
  log = [waits(1, 'Nachlass 3 %', { folder: 'Honorar', internal: true, readByNames: ['Renate', 'Mia'], createdByName: 'Renate' }), decision(2, 'Pauschale', { folder: 'Honorar' })]
  const passedOn = log[0]
  write = () => {
    log = [log[1]]
    return ok({ answered: [{ decisionId: passedOn.id, decision: null, refused: null }] })
  }
  const user = show(passedOn)
  await press(user, 'wrong')
  await user.click(screen.getByTestId('decision-decider'))
  await user.click(await screen.findByRole('option', { name: 'Ben' }))
  expect(screen.getByTestId('decision-otherwise-holds')).toHaveTextContent('It holds once Ben agrees. After that only Renate and Ben read it. You no longer do.')
  await user.click(screen.getByTestId('decision-otherwise-save'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Passed on. You no longer read it.'))
  await waitFor(() => expect(statements()).toEqual([expect.stringContaining('Pauschale')]))
  expect(window.location.pathname).toMatch(/\/decisions\/Honorar$/)
  expect(screen.queryByText(/does not exist any more/)).toBeNull()
})

describe('knowing nothing of it', () => {
  const client = { decidedByUserId: null, decidedByName: 'Fam. Steindl', askedName: 'Mia', createdByName: 'Ben' }

  it('hands it back from the card to whoever wrote it down, and goes on', async () => {
    log = [waits(1, 'Holz an der Fassade', { ...client, may: { unsure: true } }), waits(2, 'Zink')]
    const user = show()
    await user.click(screen.getByTestId('decisions-waiting'))
    write = () => answered(waits(1, 'Holz an der Fassade', { ...client, waitsForMe: false, returnedAt: '2026-12-25T10:00:00.000Z' }))
    await user.click(screen.getByTestId('decision-answer-unsure'))
    expect(await screen.findByRole('heading', { name: 'Zink' })).toBeInTheDocument()
    expect(sent[0].body.answers).toEqual([{ decisionId: log[0].id, revision: 1, answer: 'unsure' }])
    expect(toast.success).toHaveBeenCalledWith('Ben is asked where it comes from.')
    expect(screen.queryByTestId('decision-answer-unsure')).toBeNull()
  })

  it('lets the writer say who it was instead, and nothing that would confirm it', async () => {
    log = [waits(1, 'Zaun 1,50 m', { ...client, askedName: 'Leon', createdByName: 'Anna', returnedAt: '2026-12-25T10:00:00.000Z', may: { answer: false, putRight: true, withdraw: true, remind: true } })]
    write = () => answered(waits(1, 'Zaun 1,50 m', { decidedByUserId: null, decidedByName: 'Kindergartenleitung', askedName: 'Leon', waitsForMe: false }))
    const user = show(log[0])
    expect(within(screen.getByTestId('decision-actions')).getAllByTestId(/^decision-page-/).map(({ dataset }) => dataset.testid)).toEqual(['decision-page-putRight', 'decision-page-askAgain', 'decision-page-withdraw'])
    await press(user, 'putRight')
    expect(screen.queryByTestId('decision-answer-outdated')).toBeNull()
    expect(screen.getByTestId('decision-otherwise-save')).toBeDisabled()
    await user.click(screen.getByTestId('decision-decider'))
    await user.click(await screen.findByRole('option', { name: 'somebody else …' }))
    await user.type(screen.getByTestId('decision-decider-name'), 'Kindergartenleitung')
    await user.click(screen.getByTestId('decision-otherwise-save'))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.answers).toEqual([{ decisionId: log[0].id, revision: 1, answer: 'someone_else', decidedByName: 'Kindergartenleitung' }])
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Leon was asked.'))
  })

  it('lets the writer say where it comes from, and asks again', async () => {
    log = [waits(1, 'Holz an der Fassade', { ...client, askedName: 'Anna', returnedAt: '2026-12-25T10:00:00.000Z', may: { answer: false, remind: true } })]
    write = () => ok({ reminded: 1 })
    const user = show()
    expect(screen.queryByTestId('decisions-waiting')).toBeNull()
    await user.click(screen.getByTestId('decisions-sent-back'))
    expect(screen.getByTestId('decision-told')).toHaveTextContent(/Anna knows nothing of it and sent it back to you/)
    await press(user, 'askAgain')
    await user.type(screen.getByTestId('decision-ask-again-note'), 'Mail vom 3. Dezember{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ path: expect.stringContaining(`${log[0].id}/remind`), body: { note: 'Mail vom 3. Dezember' } })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Anna was asked.'))
  })
})

it('names what holds today, not what took its place first', () => {
  const [first, second, third] = [decision(1, 'Keine Kühlung', { standing: 'replaced' }), decision(2, 'Kühlung im Boden', { standing: 'replaced' }), decision(3, 'Doch keine Kühlung')]
  log = [{ ...first, replacedBy: [{ ...linkTo(second), holds: false }], nowHolds: [linkTo(third)] }, second, third]
  show(log[0])
  expect(screen.getByTestId('decision-around')).toHaveTextContent('Doch keine Kühlung')
  expect(screen.getByTestId('decision-around')).not.toHaveTextContent('Kühlung im Boden')
})

it('says who was asked once a sentence is saved that somebody else decided', async () => {
  log = [decision(1, 'Zink')]
  write = () => ok({ decision: waits(2, 'Tor in Lärche', { waitsForMe: false, askedName: 'Ben' }) })
  const user = show()
  await user.click(screen.getByTestId('decision-new'))
  await user.type(screen.getByTestId('decision-statement'), 'Tor in Lärche{Enter}')
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Ben was asked.'))
})

it('says who can mend a typing mistake to whoever cannot', async () => {
  log = [decision(1, 'Tor in Lerche', { may: { sort: true } })]
  const user = show(log[0])
  await press(user, 'change')
  expect(screen.getByTestId('decision-changing-not-mine')).toHaveTextContent('Only Anna can mend a typing mistake in the sentence.')
})

it('opens only what is undecided for whoever comes from the open points', () => {
  log = [decision(1, 'Zink', { folder: 'Dach' }), waits(2, 'Blech', { folder: 'Dach' }), decision(3, 'Lärche oder Fichte?', { standing: 'open' })]
  nav.params = new URLSearchParams('undecided')
  open()
  expect(statements().sort()).toEqual(['Blech', 'Lärche oder Fichte?'])
})

it('says that one is withdrawn, and leaves the focus in the list', async () => {
  log = [waits(1, 'Zink', { folder: 'Dach', waitsForMe: false, may: { answer: false, withdraw: true } }), decision(2, 'Blech', { folder: 'Dach' })]
  const gone = log[0]
  write = () => {
    log = [log[1]]
    return ok({ answered: [{ decisionId: gone.id, decision: null, refused: null }] })
  }
  const user = show(gone)
  await choose(user, 'withdraw')
  await user.click(await screen.findByTestId('decision-withdraw-confirm'))
  await waitFor(() => expect(statements()).toEqual(['Blech']))
  expect(toast.success).toHaveBeenCalledWith('Withdrawn.')
  await waitFor(() => expect(document.body).not.toHaveFocus())
})

describe('reminding', () => {
  it('asks the person again and says so', async () => {
    log = [waits(1, 'Blech', { waitsForMe: false, may: { remind: true } })]
    const user = show(log[0])
    write = () => ok({ reminded: 1 })
    await press(user, 'remind')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Anna was reminded.'))
    expect(sent[0].path).toContain(`${log[0].id}/remind`)
  })

  it('shows that it was sent back meanwhile instead of reminding', async () => {
    log = [waits(1, 'Blech', { waitsForMe: false, may: { remind: true } })]
    const user = show(log[0])
    write = () => {
      log = [{ ...log[0], returnedAt: '2026-12-25T10:00:00.000Z', createdByName: 'Ben', may: { ...log[0].may, remind: false } }]
      return refuse(409, 'decision-moved-on')
    }
    await press(user, 'remind')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Somebody changed this a moment ago. The current state is shown now.'))
    await waitFor(() => expect(screen.getByTestId('decision-told')).toHaveTextContent('Anna knows nothing of it'))
    expect(screen.queryByTestId('decision-page-remind')).toBeNull()
  })

  it('says why nobody was reminded', async () => {
    log = [waits(1, 'Blech', { waitsForMe: false, may: { remind: true } })]
    const user = show(log[0])
    write = () => refuse(409, 'reminded-today')
    await press(user, 'remind')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('They were already reminded today.'))
  })
})

describe('attaching', () => {
  const plan = (name: string): File => new File(['x'], name, { type: 'application/pdf' })
  const attachWindow = async (): Promise<UserEvent> => {
    log = [decision(1, 'Zink', { may: { attach: true } })]
    const user = show(log[0])
    await press(user, 'attach')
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
    expect(toast.info).toHaveBeenCalledWith('The file is in the project files now. It is not attached.')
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
