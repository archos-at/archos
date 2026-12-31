import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn(), loading: vi.fn(() => 'toast-1') } }))
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const media = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => media.phone }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/p/files/mail',
  useSearchParams: () => new URLSearchParams(),
}))

import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { capturePosthog } from '@/lib/analytics/posthog'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import {
  ADDRESS_VARIANTS,
  DETAIL_BY_ID,
  DETAIL_VARIANTS,
  FIXTURE_NOW,
  FOLDERS,
  LIST_VARIANTS,
  PROJECT_ID,
  PROJECT_NAME,
  fixtureAddressClient,
  fixtureClient,
  fixtureId,
  listPage,
} from '@/app/dev/inbound-mail/fixtures'
import { refreshInboundMailWaiting, resetInboundMailWaitingForTests } from '@/hooks/use-inbound-mail-waiting'
import { SHORTCUTS_PREFERENCE_KEY } from '@/hooks/use-shortcuts-preference'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { TOOL_ROW_SEARCH_CLASS } from '@/features/documents'
import { resetListMemoryForTests } from '../lib/list-memory'
import { resetHeldFilingsForTests } from '../lib/use-held-filings'
import { InboundMailWorkspace } from './inbound-mail-workspace'

function renderWorkspace(variant: string, overrides: Partial<Parameters<typeof InboundMailWorkspace>[0]> = {}) {
  const fixture = LIST_VARIANTS[variant]
  const client = fixtureClient({ list: fixture })
  const status = fixture.status ?? 'waiting'
  const rendered = render(
    <InboundMailWorkspace
      projectId={PROJECT_ID}
      projectName={PROJECT_NAME}
      projectClosed={fixture.closed ?? false}
      folders={FOLDERS}
      status={status}
      outcome={fixture.outcome ?? null}
      initialList={fixture.load ? null : listPage(fixture.items.filter((item) => item.status === status), fixture.nextCursor ?? null)}
      initialListFailed={fixture.load === 'error'}
      mailId={null}
      initialMail={null}
      client={client}
      addressClient={fixtureAddressClient(
        fixture.everReceived === false ? { ...(ADDRESS_VARIANTS.manager as Exclude<(typeof ADDRESS_VARIANTS)['manager'], string>), lastReceivedAt: null } : ADDRESS_VARIANTS.manager
      )}
      now={FIXTURE_NOW}
      holdMs={0}
      pollMs={1}
      initialChecked={fixture.checked}
      {...overrides}
    />
  )
  return { client, unmount: rendered.unmount }
}

async function landingReported(toastId = 'toast-1'): Promise<void> {
  const reported = () =>
    [toast.success, toast.info, toast.error].some((report) =>
      vi.mocked(report).mock.calls.some(([, options]) => (options as { id?: unknown } | undefined)?.id === toastId)
    )
  await waitFor(() => expect(reported()).toBe(true))
}

beforeEach(() => {
  vi.clearAllMocks()
  resetHeldFilingsForTests()
  resetListMemoryForTests()
  resetInboundMailWaitingForTests()
  media.phone = false
  window.localStorage.removeItem(SHORTCUTS_PREFERENCE_KEY)
})

const EXPIRING = fixtureId('mail:outsider-expiring')

async function toOverview(): Promise<void> {
  const dialog = screen.getByTestId('filing-dialog')
  for (let guard = 0; dialog.dataset.step !== 'overview' && guard < 5; guard += 1) await userEvent.click(within(dialog).getByTestId('filing-next'))
}

function renderOpen(variant: string, mailId: string, overrides: Partial<Parameters<typeof InboundMailWorkspace>[0]> = {}) {
  const fixture = DETAIL_BY_ID.get(mailId)
  return renderWorkspace(variant, { mailId, initialMail: fixture?.view ?? null, initialText: fixture?.text ?? null, ...overrides })
}

function listWithout(variant: string, ...gone: string[]) {
  const items = LIST_VARIANTS[variant].items.filter((item) => item.status === 'waiting' && !gone.includes(item.id))
  return listPage(items, null)
}

function pagedClient(items = LIST_VARIANTS.many.items.filter((item) => item.status === 'waiting')) {
  const client = fixtureClient({ list: { items } })
  const list = vi.spyOn(client, 'list').mockImplementation(async (_projectId, query = {}) => {
    const from = Number(query.cursor ?? 0)
    const to = from + (query.limit ?? 25)
    return listPage(items.slice(from, to), to < items.length ? String(to) : null)
  })
  return { client, list, items }
}

describe('InboundMailWorkspace', () => {
  it('keeps a conversation whole under its heading, in „Braucht Sie“ while any reply needs a look, and files its ready replies from the toolbar', () => {
    renderWorkspace('thread-group')
    const thread = screen.getByRole('region', { name: /5 new mails/ })
    expect(within(thread).getByRole('heading', { name: 'Stellplatznachweis' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /3 new mails/ })).toBeNull()
    expect(screen.getByTestId('readiness-needs_you').compareDocumentPosition(thread) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('readiness-file-all')).toHaveTextContent('File all 3')
  })

  it('files the first twenty of a longer conversation, the most one request decides, and says so before the press', async () => {
    const { client } = renderWorkspace('worst-case')
    const file = vi.spyOn(client, 'file')
    const press = screen.getByTestId('readiness-file-all')
    expect(press).toHaveTextContent('File the first 20')
    await userEvent.click(press)
    await userEvent.click(await screen.findByTestId('bulk-file-confirm'))
    await waitFor(() => expect(file).toHaveBeenCalledTimes(1))
    expect(file.mock.calls[0][1].mails).toHaveLength(20)
    await landingReported()
  })

  it('heads the list with „Ablagebereit“ and „Braucht Sie“, and says on each waiting row what it needs', () => {
    renderWorkspace('many')
    expect(screen.getByTestId('readiness-ready')).toHaveTextContent('Ready to file1')
    expect(screen.getByTestId('readiness-needs_you')).toHaveTextContent('Needs you8')
    const nameStop = screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['name-stop'].view.id}`)
    expect(within(nameStop).getByTestId('inbound-mail-row-reason')).toHaveTextContent('Check an attachment')
    const unvouched = screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['unverified-thread'].view.id}`)
    expect(within(unvouched).getByTestId('inbound-mail-row-reason')).toHaveAttribute('data-reason', 'needs_person')
    const forged = screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['impersonation-colleague'].view.id}`)
    expect(within(forged).queryByTestId('inbound-mail-row-reason')).toBeNull()
  })

  it('phrases a held writer’s row for its reader: a colleague checks the sender of a writer’s unsigned mail under „Braucht Sie“ (amendment of 2026-11-19)', () => {
    const { unmount } = renderWorkspace('claimed')
    const row = (variant: string) => screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS[variant].view.id}`)
    const claimed = within(row('claimed-by-colleague')).getByTestId('inbound-mail-row-reason')
    expect(claimed).toHaveAttribute('data-reason', 'sender')
    expect(claimed).toHaveTextContent('Check the sender')
    expect(screen.getByTestId('readiness-needs_you')).toBeInTheDocument()
    expect(screen.queryByTestId('readiness-others')).toBeNull()
    expect(within(row('not-filed')).getByTestId('inbound-mail-row-reason')).toHaveTextContent('Not filed directly · Choose a folder')
    unmount()
    renderWorkspace('own')
    const own = within(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['own-unverified'].view.id}`)).getByTestId('inbound-mail-row-reason')
    expect(own).toHaveAttribute('data-reason', 'own')
    expect(own).toHaveTextContent('Did you send it? Confirm it')
    expect(within(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS.impersonation.view.id}`)).getByTestId('inbound-mail-row-impersonation')).toHaveTextContent(
      'Your address, rejected by your domain · check it'
    )
    expect(screen.queryByText('Check the sender')).toBeNull()
  })

  it('files every ready mail from the „Bereit“ heading after the bulk confirmation', async () => {
    const { client } = renderWorkspace('many')
    const file = vi.spyOn(client, 'file')
    expect(screen.getByTestId('readiness-file-all')).toHaveTextContent(/^File all 3$/)
    await userEvent.click(screen.getByTestId('readiness-file-all'))
    const destinations = await screen.findByTestId('bulk-destinations')
    expect(destinations).toHaveTextContent('In mail thread “Stellplatznachweis”: 2')
    expect(destinations).toHaveTextContent('In mail thread “Verfahren MA 37”: 1')
    await userEvent.click(screen.getByTestId('bulk-file-confirm'))
    await waitFor(() => expect(file).toHaveBeenCalledTimes(1))
    expect(file.mock.calls[0][1].mails).toHaveLength(3)
    expect(capturePosthog).toHaveBeenCalledWith('inbound_mail_filed_as_suggested', expect.objectContaining({ surface: 'ready_section', mails: 3 }))
    await landingReported()
  })

  it('lists an outsider’s unconfirmed mail as a row with its trust glyph, and folds only automatic mail', async () => {
    renderWorkspace('unverified-group')
    const outsider = screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['external-unverified'].view.id}`)
    expect(screen.getByTestId('quiet-group')).not.toContainElement(outsider)
    expect(within(outsider).getByTestId('sender-trust-glyph')).toBeInTheDocument()
    const toggle = screen.getByTestId('quiet-group-toggle')
    expect(toggle).toHaveTextContent('Automatic1')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(within(screen.getByTestId('quiet-group')).getAllByTestId('inbound-mail-row-link')).toHaveLength(1)
  })

  it('says, calmly and dated, until when an outsider’s mail stays in its last days, and lifts it to the top of its section', () => {
    renderWorkspace('many')
    const row = screen.getByTestId(`inbound-mail-row-${EXPIRING}`)
    const day = new Intl.DateTimeFormat('en', { day: '2-digit', month: '2-digit' }).format(new Date(FIXTURE_NOW + 2 * 86_400_000))
    expect(within(row).getByTestId('inbound-mail-row-expiry')).toHaveTextContent(`until ${day}`)
    const heading = screen.getByTestId('readiness-needs_you')
    const below = screen.getAllByTestId(/^inbound-mail-row-[0-9a-f]/).filter((candidate) => heading.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(below[0]).toBe(row)
    expect(within(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['member-verified'].view.id}`)).queryByTestId('inbound-mail-row-expiry')).toBeNull()
  })

  it('filters the rows by sender and subject on a phone, in the list’s own field, says the count once, and offers to clear a search that finds nothing', async () => {
    media.phone = true
    renderWorkspace('many')
    const search = screen.getByRole('searchbox', { name: 'Filter mail by sender, subject or attachment' })
    await userEvent.type(search, 'novak')
    expect(screen.getAllByTestId('inbound-mail-row-link')).toHaveLength(1)
    expect(screen.getByTestId('inbound-mail-search-status')).toHaveTextContent('1 match')
    await userEvent.clear(search)
    await userEvent.type(search, 'zzz')
    expect(screen.getByTestId('inbound-mail-no-match')).toHaveTextContent('No mail matches “zzz”')
    await userEvent.click(within(screen.getByTestId('inbound-mail-no-match')).getByRole('button', { name: 'Clear search' }))
    expect(screen.getAllByTestId('inbound-mail-row-link').length).toBeGreaterThan(1)
  })

  it('teaches the address when nothing ever arrived, and says „all done“ otherwise', async () => {
    renderWorkspace('empty')
    expect(await screen.findByTestId('inbound-mail-never')).toHaveTextContent('No mail to this project yet')
    expect(screen.getByTestId('inbound-mail-never-lead')).toHaveTextContent('Put this address in Cc when you write about the project.')
    expect(await screen.findByTestId('inbound-mail-address')).toHaveTextContent('project+bauplatz-12-wohnbau-seestadt.k3x7q2m5p4ab@inbox.example.org')
    expect(screen.getByTestId('address-copy')).toBeInTheDocument()
    expect(screen.getByTestId('address-not-postfach')).toHaveTextContent('The Inbox shows notices for you.')
    expect(screen.getByTestId('address-setup-toggle')).toHaveAttribute('aria-expanded', 'false')
  })

  it('knows at the first paint that nothing ever arrived, so no search or filter stands there to vanish', () => {
    const never = { ...(ADDRESS_VARIANTS.manager as Exclude<(typeof ADDRESS_VARIANTS)['manager'], string>), lastReceivedAt: null }
    const addressClient = fixtureAddressClient(never)
    const get = vi.spyOn(addressClient, 'get')
    renderWorkspace('empty', { initialAddress: never, addressClient })
    expect(screen.getByTestId('inbound-mail-never')).toHaveTextContent('No mail to this project yet')
    expect(screen.getByTestId('filter-waiting').closest('.hidden')).not.toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it('holds the height of the phone’s search field until the page knows it is on a phone', () => {
    const { unmount } = renderWorkspace('many')
    expect(screen.getByTestId('inbound-mail-search-held')).toHaveClass('hidden', 'phone:block', 'h-11')
    unmount()
    media.phone = true
    renderWorkspace('many')
    expect(screen.queryByTestId('inbound-mail-search-held')).toBeNull()
  })

  it('says a failed list in its own words', () => {
    renderWorkspace('error')
    expect(screen.getByText('Project mail could not be loaded.')).toBeInTheDocument()
  })

  it('walks the rows with J and K, selects with X and opens with Enter', async () => {
    renderWorkspace('one')
    const id = DETAIL_VARIANTS['member-verified'].view.id
    fireEvent.keyDown(window, { key: 'j' })
    const row = await screen.findByTestId(`inbound-mail-row-${id}`)
    expect(row).toHaveAttribute('data-focused', 'true')
    expect(row).toHaveAttribute('data-cursor', 'true')
    expect(row.querySelector('[aria-hidden].absolute.left-0')).toBeNull()
    fireEvent.keyDown(window, { key: 'x' })
    expect(within(screen.getByTestId(`inbound-mail-row-${id}`)).getByTestId('inbound-mail-row-checkbox')).toBeChecked()
    expect(await screen.findByTestId('inbound-mail-selection-bar')).toHaveTextContent('1 selected')
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining(`/files/mail/${id}`))
  })

  it('picks as Dateien does: no boxes at rest, „Select“ shows them, a press on a row ticks it, the bar’s × ends it', async () => {
    renderWorkspace('many')
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const row = await screen.findByTestId(`inbound-mail-row-${id}`)
    expect(within(row).queryByTestId('inbound-mail-row-checkbox')).toBeNull()
    expect(screen.queryByTestId('inbound-mail-selection-bar')).toBeNull()
    const toggle = screen.getByTestId('selection-start')
    await userEvent.click(toggle)
    expect(screen.getByTestId('selection-start')).toBe(toggle)
    expect(toggle).toHaveAccessibleName('Done')
    expect(toggle).toHaveFocus()
    expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveTextContent('0 selected')
    expect(screen.getByTestId('selection-file')).toBeDisabled()
    await userEvent.click(within(row).getByTestId('inbound-mail-row-link'))
    expect(nav.push).not.toHaveBeenCalled()
    expect(within(screen.getByTestId(`inbound-mail-row-${id}`)).getByTestId('inbound-mail-row-checkbox')).toBeChecked()
    expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveTextContent('1 selected')
    await userEvent.click(screen.getByTestId('selection-clear'))
    expect(screen.queryByTestId('inbound-mail-selection-bar')).toBeNull()
    expect(within(screen.getByTestId(`inbound-mail-row-${id}`)).queryByTestId('inbound-mail-row-checkbox')).toBeNull()

    await userEvent.click(toggle)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('inbound-mail-selection-bar')).toBeNull()
  })

  it('ignores the keys while the person types', () => {
    renderWorkspace('one')
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    fireEvent.keyDown(input, { key: 'j' })
    expect(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['member-verified'].view.id}`)).not.toHaveAttribute('data-focused')
    input.remove()
  })

  it('files the ready part of a selection, names the mail that stays, and says where the rest goes', async () => {
    const { client } = renderWorkspace('bulk-blocked')
    const fileSpy = vi.spyOn(client, 'file')
    const file = await screen.findByTestId('selection-file')
    expect(file).toHaveTextContent('File 1')
    expect(file).toBeEnabled()
    expect(screen.queryByTestId('selection-why')).toBeNull()
    expect(screen.getByTestId('selection-preview')).toHaveTextContent('File 1 of 2')
    expect(screen.getByTestId('selection-preview-held')).toHaveTextContent(/stays in Project mail/)
    expect(screen.getByTestId('selection-preview-groups')).toHaveTextContent('→')
    await userEvent.click(file)
    await userEvent.click(await screen.findByTestId('bulk-file-confirm'))
    await waitFor(() => expect(fileSpy).toHaveBeenCalledTimes(1))
    expect(fileSpy.mock.calls[0][1].mails.map((mail) => mail.mailId)).toEqual([DETAIL_VARIANTS['member-verified'].view.id])
    await landingReported()
  })

  it('blocks the bar only when nothing picked is ready, and says why under the count', async () => {
    renderWorkspace('bulk-blocked')
    await userEvent.click(within(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['member-verified'].view.id}`)).getByTestId('inbound-mail-row-link'))
    const file = screen.getByTestId('selection-file')
    await waitFor(() => expect(screen.getByTestId('selection-why')).toHaveTextContent(/needs its sender confirmed/))
    expect(file).toBeDisabled()
    expect(file).toHaveAccessibleDescription(/needs its sender confirmed/)
  })

  it('never offers an impersonation for bulk filing: no checkbox, a red label, and X does not select it', async () => {
    renderWorkspace('many')
    const row = await screen.findByTestId(`inbound-mail-row-${DETAIL_VARIANTS['impersonation-colleague'].view.id}`)
    await userEvent.click(screen.getByTestId('selection-start'))
    expect(within(row).queryByTestId('inbound-mail-row-checkbox')).toBeNull()
    expect(within(row).getByTestId('inbound-mail-row-impersonation')).toHaveTextContent('Poses as Miriam Huber · do not file')
    const other = screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['member-verified'].view.id}`)
    expect(within(other).getByTestId('inbound-mail-row-checkbox')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('selection-clear'))
    for (let step = 0; step < 10 && row.dataset.focused !== 'true'; step += 1) {
      fireEvent.keyDown(window, { key: 'j' })
      await waitFor(() => expect(screen.getAllByTestId(/^inbound-mail-row-/).some((candidate) => candidate.dataset.focused === 'true')).toBe(true))
    }
    expect(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS['impersonation-colleague'].view.id}`)).toHaveAttribute('data-focused', 'true')
    fireEvent.keyDown(window, { key: 'x' })
    expect(screen.queryByTestId('inbound-mail-selection-bar')).toBeNull()
  })

  it('files a complete selection after a confirmation grouped by destination', async () => {
    const { client } = renderWorkspace('selected')
    const file = vi.spyOn(client, 'file')
    await waitFor(() => expect(screen.getByTestId('selection-file')).toBeEnabled())
    await userEvent.click(screen.getByTestId('selection-file'))
    expect(await screen.findByTestId('bulk-destinations')).toHaveTextContent('In mail thread “Stellplatznachweis”: 2')
    await userEvent.click(screen.getByTestId('bulk-file-confirm'))
    await waitFor(() => expect(file).toHaveBeenCalled())
    const body = file.mock.calls[0][1]
    expect(body.mails).toHaveLength(2)
    for (const decision of body.mails) {
      expect(decision).not.toHaveProperty('acknowledgeSender')
      expect(decision).not.toHaveProperty('acknowledgeRisk')
    }
    await landingReported()
  })

  it('asks before dismissing a selection with ⌫', async () => {
    renderWorkspace('selected')
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    expect(await screen.findByText('Dismiss 2 mails?')).toBeInTheDocument()
  })

  describe('dismissing more mails than one request takes', () => {
    const many = LIST_VARIANTS['worst-case'].items.filter((item) => item.status === 'waiting').slice(0, 23)
    const dismissAll = async (client: ReturnType<typeof fixtureClient>) => {
      renderWorkspace('worst-case', { client, initialList: listPage(many, null), initialChecked: many.map((mail) => mail.id) })
      await userEvent.click(screen.getByTestId('selection-dismiss'))
      await userEvent.click(await screen.findByTestId('bulk-dismiss-confirm'))
    }

    it('sends them in parts the server accepts and says the whole number once', async () => {
      const client = fixtureClient({ list: LIST_VARIANTS['worst-case'] })
      const dismiss = vi.spyOn(client, 'dismiss')
      await dismissAll(client)
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('23 mails dismissed'))
      expect(dismiss.mock.calls.map(([, body]) => body.mailIds.length)).toEqual([20, 3])
      expect(screen.queryByTestId('inbound-mail-selection-bar')).toBeNull()
    })

    it('keeps only the mails a failed part left ticked, and the question open for them', async () => {
      const client = fixtureClient({ list: { ...LIST_VARIANTS['worst-case'], items: many, nextCursor: undefined } })
      const send = client.dismiss
      vi.spyOn(client, 'dismiss').mockImplementation((projectId, body) => (body.mailIds.length === 20 ? send(projectId, body) : Promise.reject(new Error('offline'))))
      await dismissAll(client)
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('That did not work. Try again.'))
      expect(await screen.findByText('Dismiss 3 mails?')).toBeInTheDocument()
      expect(toast.success).not.toHaveBeenCalled()
    })
  })

  describe('a mail that cannot be read before „Alle … ablegen“', () => {
    const askWith = async (error: Error) => {
      const { client } = renderWorkspace('many')
      const read = client.get
      let first = true
      vi.spyOn(client, 'get').mockImplementation((projectId, mailId) => {
        if (!first) return read(projectId, mailId)
        first = false
        return Promise.reject(error)
      })
      await userEvent.click(screen.getByTestId('readiness-file-all'))
      await waitFor(() => expect(toast.error).toHaveBeenCalled())
      expect(screen.queryByTestId('bulk-file-confirm')).toBeNull()
    }

    it('is a failed read while the server or the network fails, never „already handled“', async () => {
      await askWith(new ApiRequestError('unavailable', 503))
      expect(toast.error).toHaveBeenCalledWith('That did not work. Try again.')
    })

    it('is already handled once the server no longer has it', async () => {
      await askWith(new ApiRequestError('Mail not found', 404))
      expect(toast.error).toHaveBeenCalledWith('Some of the selected mail is already handled.')
    })
  })

  it('opens the next waiting mail after the open one is dismissed, and puts the focus on its row', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client } = renderOpen('many', id)
    const dismiss = vi.spyOn(client, 'dismiss')
    vi.spyOn(client, 'list').mockResolvedValue(listWithout('many', id))
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    await waitFor(() => expect(dismiss).toHaveBeenCalledWith(PROJECT_ID, { mailIds: [id] }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/\/files\/mail\/[0-9a-f-]+$/)))
    const next = (nav.replace.mock.calls.at(-1)?.[0] as string).split('/').at(-1)
    expect(next).not.toBe(id)
    expect(screen.getByTestId(`inbound-mail-row-${next}`)).toHaveAttribute('data-focused', 'true')
  })

  it('opens the next mail as soon as the open one is filed, and reports its landing in a toast meanwhile', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    vi.mocked(toast.loading).mockReturnValueOnce('landing-of-the-open-mail')
    const { client } = renderOpen('many', id)
    const file = vi.spyOn(client, 'file')
    vi.spyOn(client, 'get').mockReturnValue(new Promise(() => {}))
    await userEvent.click(screen.getByTestId('decision-open'))
    await userEvent.click(within(await screen.findByTestId('filing-dialog')).getByTestId('decision-file'))
    await waitFor(() => expect(file).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/\/files\/mail\/[0-9a-f-]+$/)))
    const next = (nav.replace.mock.calls.at(-1)?.[0] as string).split('/').at(-1)
    expect(next).not.toBe(id)
    expect(screen.getByTestId(`inbound-mail-row-${next}`)).toHaveAttribute('data-focused', 'true')
    expect(toast.loading).toHaveBeenCalledWith('Filing the mail', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }))
    expect(toast.loading).toHaveBeenCalledWith('Being filed …', { id: 'landing-of-the-open-mail', action: undefined })
    expect(toast.success).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'landing-of-the-open-mail' }))
  })

  it('holds a filing behind „Undo“: the mail leaves the list at once, and undoing sends nothing and opens it again', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client } = renderOpen('many', id, { holdMs: 60_000 })
    const file = vi.spyOn(client, 'file')
    await userEvent.click(screen.getByTestId('decision-open'))
    await userEvent.click(within(await screen.findByTestId('filing-dialog')).getByTestId('decision-file'))
    await waitFor(() => expect(screen.queryByTestId(`inbound-mail-row-${id}`)).toBeNull())
    const call = vi.mocked(toast.loading).mock.calls.find(([label]) => label === 'Filing the mail')
    const options = call?.[1] as { action: { label: string; onClick: () => void } }
    expect(options.action.label).toBe('Undo')
    act(() => options.action.onClick())
    expect(await screen.findByTestId(`inbound-mail-row-${id}`)).toBeInTheDocument()
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining(`/files/mail/${id}`))
    expect(file).not.toHaveBeenCalled()
  })

  it('keeps a held filing through a remount, as moving to the next mail is, and sends nothing until the hold ends', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client, unmount } = renderOpen('many', id, { holdMs: 60_000 })
    const file = vi.spyOn(client, 'file')
    await userEvent.click(screen.getByTestId('decision-open'))
    await userEvent.click(within(await screen.findByTestId('filing-dialog')).getByTestId('decision-file'))
    unmount()
    renderWorkspace('many', { holdMs: 60_000 })
    expect(screen.queryByTestId(`inbound-mail-row-${id}`)).toBeNull()
    expect(file).not.toHaveBeenCalled()
  })

  it('lists a mail again whose filing the server accepted and could not carry out, on the page the person has gone on to', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client, unmount } = renderOpen('many', id, { holdMs: 1 })
    const put = { back: (): void => undefined }
    const accept = client.file
    vi.spyOn(client, 'file').mockImplementation(async (projectId, body) => {
      const answer = await accept(projectId, body)
      const [accepted] = answer.mails
      const listed = LIST_VARIANTS.many.items.filter((item) => item.status === 'waiting')
      const now = (waitingParts: number) => listPage(listed.map((item) => (item.id === id ? { ...item, updatedAt: accepted.updatedAt, waitingParts } : item)), null)
      vi.spyOn(client, 'list').mockResolvedValue(now(0))
      const landing = new Promise<void>((resolve) => (put.back = resolve))
      vi.spyOn(client, 'get').mockImplementation(async () => {
        await landing
        vi.spyOn(client, 'list').mockResolvedValue(now(1))
        return { ...accepted, parts: accepted.parts.map((part) => ({ ...part, state: 'waiting' as const, lastFailure: 'quota' as const })) }
      })
      return answer
    })
    await userEvent.click(screen.getByTestId('decision-open'))
    await userEvent.click(within(await screen.findByTestId('filing-dialog')).getByTestId('decision-file'))
    unmount()
    renderWorkspace('many', { client })
    await waitFor(() => expect(toast.loading).toHaveBeenCalledWith('Being filed …', expect.anything()))
    await act(async () => {})
    expect(screen.queryByTestId(`inbound-mail-row-${id}`)).toBeNull()
    await act(async () => put.back())
    expect(await screen.findByTestId(`inbound-mail-row-${id}`)).toBeInTheDocument()
  })

  it('shows a mail restored under „Handled“ and filed from there as being filed, then as filed, with nothing left to press', async () => {
    const id = DETAIL_VARIANTS.dismissed.view.id
    renderOpen('dismissed', id)
    await userEvent.click(await screen.findByTestId('detail-restore'))
    await userEvent.click(await screen.findByTestId('decision-open'))
    await toOverview()
    await userEvent.click(within(screen.getByTestId('filing-dialog')).getByTestId('decision-file'))
    expect(await screen.findByTestId('detail-filing')).toBeInTheDocument()
    expect(screen.queryByTestId('decision-bar')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('detail-filing')).toBeNull())
    expect(screen.getByTestId('message-filed')).toBeInTheDocument()
    expect(screen.queryByTestId('decision-bar')).toBeNull()
  })

  describe('a new thread whose name the office’s check stops', () => {
    const fixture = DETAIL_VARIANTS['new-thread']
    const stoppedBy = (partId: string) => new ApiRequestError('stopped', 409, 'name_stop', { reason: 'name_stop', partId, terms: ['Honorar'] })
    const messageId = fixture.view.parts.find((part) => part.kind === 'message')!.id

    const reopenFromToast = async (client: ReturnType<typeof fixtureClient>, unmount: () => void) => {
      const refused = await waitFor(() => {
        const call = vi.mocked(toast.error).mock.calls.find(([, options]) => (options as { action?: unknown } | undefined)?.action)
        expect(call).toBeDefined()
        return call![1] as { action: { label: string; onClick: () => void } }
      })
      expect(refused.action.label).toBe('View')
      act(() => refused.action.onClick())
      expect(nav.push).toHaveBeenLastCalledWith(expect.stringContaining(`/files/mail/${fixture.view.id}`))
      unmount()
      renderOpen('many', fixture.view.id, { client })
      await userEvent.click(screen.getByTestId('decision-open'))
      const dialog = await screen.findByTestId('filing-dialog')
      expect(within(dialog).getByTestId('thread-name-stop')).toHaveTextContent('Name check: “Honorar”')
      return dialog
    }

    it('offers the way back to the mail, which names the term and files once the name is released', async () => {
      const { client, unmount } = renderOpen('many', fixture.view.id)
      const file = vi.spyOn(client, 'file').mockRejectedValueOnce(stoppedBy(messageId))
      await userEvent.click(screen.getByTestId('decision-open'))
      await userEvent.click(within(await screen.findByTestId('filing-dialog')).getByTestId('decision-file'))
      const dialog = await reopenFromToast(client, unmount)
      await userEvent.click(within(dialog).getByTestId('thread-release-name'))
      await toOverview()
      await userEvent.click(within(dialog).getByTestId('decision-file'))
      await waitFor(() => expect(file).toHaveBeenCalledTimes(2))
      expect(file.mock.calls[1][1].mails[0].message?.thread).toMatchObject({ action: 'create', screeningRelease: 'name' })
      await landingReported()
    })
  })

  describe('an attachment renamed to a name the office’s check stops', () => {
    const fixture = DETAIL_VARIANTS['member-verified']

    it('can be released where it is filed, under the name the person gave it', async () => {
      const { client, unmount } = renderOpen('many', fixture.view.id)
      const file = vi.spyOn(client, 'file').mockImplementationOnce(async (_projectId, body) => {
        const partId = body.mails[0].parts[0].partId
        throw new ApiRequestError('stopped', 409, 'name_stop', { reason: 'name_stop', partId, terms: ['Honorar'] })
      })
      await userEvent.click(screen.getByTestId('decision-open'))
      await toOverview()
      await userEvent.click(within(screen.getByTestId('filing-dialog')).getByTestId('decision-file'))
      await waitFor(() => expect(toast.error).toHaveBeenCalled())
      unmount()

      renderOpen('many', fixture.view.id, { client })
      await userEvent.click(screen.getByTestId('decision-open'))
      const dialog = await screen.findByTestId('filing-dialog')
      expect(within(dialog).getByTestId('note-name-stop')).toHaveTextContent('Name check: “Honorar”')
      await userEvent.click(within(dialog).getByTestId('attachment-release-name'))
      await toOverview()
      await userEvent.click(within(dialog).getByTestId('decision-file'))

      await waitFor(() => expect(file).toHaveBeenCalledTimes(2))
      const [first, second] = file.mock.calls.map(([, body]) => body.mails[0].parts[0])
      expect(second).toEqual({ ...first, screeningRelease: 'name' })
    })
  })

  it('never dismisses the hidden open mail with ⌫ while picking with nothing ticked', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client } = renderOpen('many', id)
    const dismiss = vi.spyOn(client, 'dismiss')
    await userEvent.click(screen.getByTestId('selection-start'))
    fireEvent.keyDown(document.body, { key: 'Backspace' })
    await act(async () => {})
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('leaves a mail that still waits (a restore, a filing that failed) where it is', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client } = renderOpen('many', id)
    vi.spyOn(client, 'list').mockResolvedValue(listWithout('many'))
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    await act(async () => {})
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it('opens the next mail on a phone too after a decision, and the list only when none is left', async () => {
    media.phone = true
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client, unmount } = renderOpen('many', id)
    vi.spyOn(client, 'list').mockResolvedValue(listWithout('many', id))
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/\/files\/mail\/[0-9a-f-]+$/)))
    expect((nav.replace.mock.calls.at(-1)?.[0] as string).split('/').at(-1)).not.toBe(id)
    unmount()
    nav.replace.mockClear()
    const only = renderOpen('one', id)
    vi.spyOn(only.client, 'list').mockResolvedValue(listWithout('one', id))
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/app/projects/${PROJECT_ID}/files/mail`))
  })

  it('never dismisses with ⌫ while a button or a box has the focus', async () => {
    const id = DETAIL_VARIANTS['member-verified'].view.id
    const { client } = renderOpen('many', id)
    const dismiss = vi.spyOn(client, 'dismiss')
    await userEvent.click(screen.getByTestId('selection-start'))
    const box = within(screen.getByTestId(`inbound-mail-row-${DETAIL_VARIANTS.revision.view.id}`)).getByTestId('inbound-mail-row-checkbox')
    box.focus()
    fireEvent.keyDown(box, { key: 'Backspace' })
    const button = screen.getByTestId('filter-handled')
    button.focus()
    fireEvent.keyDown(button, { key: 'Delete' })
    await act(async () => {})
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('dismisses an outsider’s unconfirmed mail on ⌫ without asking, as any other, with the undo', async () => {
    const { client } = renderOpen('many', EXPIRING)
    const dismiss = vi.spyOn(client, 'dismiss')
    vi.spyOn(client, 'list').mockResolvedValue(listWithout('many', EXPIRING))
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Backspace' })
    })
    await waitFor(() => expect(dismiss).toHaveBeenCalledWith(PROJECT_ID, { mailIds: [EXPIRING] }))
    expect(screen.queryByText('Dismiss this mail?')).toBeNull()
    expect(toast.success).toHaveBeenCalledWith('Mail dismissed', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }))
  })

  it('reads the list again when the shared count sees mail arrive', async () => {
    const { client } = renderWorkspace('one')
    await act(async () => {
      await refreshInboundMailWaiting(PROJECT_ID, client)
    })
    const later = Date.now() + 60_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
    vi.spyOn(client, 'list').mockResolvedValue(listPage(LIST_VARIANTS['unverified-group'].items, null))
    await act(async () => {
      await refreshInboundMailWaiting(PROJECT_ID, client)
    })
    expect(await screen.findByTestId(`inbound-mail-row-${EXPIRING}`)).toBeInTheDocument()
    clock.mockRestore()
  })

  describe('more mails than the first page', () => {
    const rows = () => screen.getAllByTestId('inbound-mail-row-link').length
    const renderFirstPage = () => {
      const first = LIST_VARIANTS['worst-case'].items
      const items = [...first, ...LIST_VARIANTS.many.items.filter((item) => item.status === 'waiting' && !first.some((mail) => mail.id === item.id))]
      const { client, list } = pagedClient(items)
      renderWorkspace('worst-case', { client, initialList: listPage(items.slice(0, 25), '25'), initialChecked: [items[1].id, items.at(-1)!.id] })
      return { client, list, items }
    }

    it('still has them and the ticks after another mail is opened, which mounts the list again', async () => {
      const { client, items } = pagedClient()
      const first = listPage(items.slice(0, 25), '25')
      const before = renderWorkspace('worst-case', { client, initialList: first, initialChecked: [items[1].id] })
      await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull())
      const loaded = rows()
      before.unmount()

      renderWorkspace('worst-case', { client, initialList: first, mailId: items[2].id, initialChecked: undefined })

      expect(rows()).toEqual(loaded)
      expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveAccessibleName('1 selected')
    })

    it('keeps them and the ticks on them when the list is read again', async () => {
      const { client, items } = renderFirstPage()
      expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveAccessibleName('1 selected')
      await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
      await waitFor(() => expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveAccessibleName('2 selected'))
      const loaded = rows()
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
      await act(async () => {
        await refreshInboundMailWaiting(PROJECT_ID, client)
      })
      vi.mocked(client.list).mockClear()
      items[0] = { ...items[0], updatedAt: new Date(Date.now()).toISOString() }
      await act(async () => {
        await refreshInboundMailWaiting(PROJECT_ID, client)
      })
      await waitFor(() => expect(vi.mocked(client.list).mock.calls.length).toBeGreaterThan(1))
      await act(async () => {})
      clock.mockRestore()
      expect(rows()).toBe(loaded)
      expect(screen.getByTestId('inbound-mail-selection-bar')).toHaveAccessibleName('2 selected')
    })

    it('never lets an older answer bring back a mail decided meanwhile', async () => {
      const { client, list, items } = renderFirstPage()
      const decided = items[1].id
      const served = list.getMockImplementation()!
      let release = (): void => undefined
      list.mockImplementationOnce(async (...query) => {
        const page = await served(...query)
        await new Promise<void>((resolve) => (release = resolve))
        return page
      })
      vi.spyOn(client, 'dismiss').mockImplementation(async () => {
        items.splice(1, 1)
        return { mails: [] }
      })
      await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
      await userEvent.click(screen.getByTestId('selection-dismiss'))
      await userEvent.click(await screen.findByTestId('bulk-dismiss-confirm'))
      await waitFor(() => expect(screen.queryByTestId(`inbound-mail-row-${decided}`)).toBeNull())
      await act(async () => release())
      expect(screen.queryByTestId(`inbound-mail-row-${decided}`)).toBeNull()
      expect(rows()).toBeGreaterThan(25)
    })
  })

  it('says after „Alle … ablegen“ how many mails went where, once they landed, with a way to look', async () => {
    renderWorkspace('many')
    await userEvent.click(screen.getByTestId('readiness-file-all'))
    await userEvent.click(await screen.findByTestId('bulk-file-confirm'))
    await waitFor(() => expect(toast.loading).toHaveBeenCalledWith('3 mails are being filed as suggested', expect.anything()))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('3 mails filed', expect.objectContaining({ id: 'toast-1' })))
    const options = vi.mocked(toast.success).mock.calls.find(([title]) => title === '3 mails filed')?.[1] as { description: React.ReactElement; action: { label: string; onClick: () => void } }
    render(options.description)
    expect(screen.getByTestId('bulk-landed').textContent).toBe(
      '2 mail texts →\u00A0“Stellplatznachweis”Mail text →\u00A0“Verfahren MA 37”1 file →\u00A0Behörde1 file →\u00A0Behörde/Bescheide1 file →\u00A0Tragwerk'
    )
    expect(options.action.label).toBe('View')
    act(() => options.action.onClick())
    expect(nav.replace).toHaveBeenLastCalledWith(expect.stringContaining('status=handled'))
  })

  describe('the search in the tool row', () => {
    const inRow = (overrides: Partial<Parameters<typeof InboundMailWorkspace>[0]> = {}) => {
      const fixture = LIST_VARIANTS.many
      return render(
        <ProjectSectionFrame projectId={PROJECT_ID} projectName={PROJECT_NAME} pathname={`/app/projects/${PROJECT_ID}/files/mail`}>
          <InboundMailWorkspace
            projectId={PROJECT_ID}
            projectName={PROJECT_NAME}
            projectClosed={false}
            folders={FOLDERS}
            status="waiting"
            outcome={null}
            initialList={listPage(fixture.items.filter((item) => item.status === 'waiting'), null)}
            mailId={null}
            initialMail={null}
            client={fixtureClient({ list: fixture })}
            addressClient={fixtureAddressClient(ADDRESS_VARIANTS.manager)}
            now={FIXTURE_NOW}
            {...overrides}
          />
        </ProjectSectionFrame>
      )
    }
    const field = () => within(screen.getByTestId('inbound-mail-tools')).getByRole('textbox', { name: 'Filter mail by sender, subject or attachment' })
    const rows = () => screen.queryAllByTestId('inbound-mail-row-link')
    const PHOTO = DETAIL_VARIANTS['mixed-attachments'].view.id

    it('stands in the tool row on the desk, not over the list, and finds a mail by an attachment’s name (Foto_Baustelle.jpg)', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState')
      const user = userEvent.setup()
      inRow()
      expect(field()).toHaveAttribute('placeholder', 'Search the project mail …')
      expect(field().closest('form')).toHaveClass(...TOOL_ROW_SEARCH_CLASS.split(' '))
      expect(within(screen.getByTestId('inbound-mail-list')).queryByRole('searchbox')).toBeNull()
      await user.type(field(), 'foto_baustelle')
      expect(rows()).toHaveLength(1)
      expect(screen.getByTestId(`inbound-mail-row-${PHOTO}`)).toBeInTheDocument()
      expect(screen.getByTestId('inbound-mail-search-status')).toHaveTextContent('1 match')
      expect(replaceState).toHaveBeenLastCalledWith(null, '', `/app/projects/${PROJECT_ID}/files/mail?q=foto_baustelle`)
    })

    it('says in the list’s empty state that nothing matches, and its button or Escape clears the search', async () => {
      const user = userEvent.setup()
      inRow()
      const all = rows().length
      await user.type(field(), 'zzz')
      expect(screen.getByTestId('inbound-mail-no-match')).toHaveTextContent('No mail matches “zzz”')
      await user.click(within(screen.getByTestId('inbound-mail-no-match')).getByRole('button', { name: 'Clear search' }))
      expect(field()).toHaveValue('')
      expect(rows()).toHaveLength(all)

      await user.type(field(), 'zzz')
      await user.keyboard('{Escape}')
      expect(field()).toHaveValue('')
      expect(rows()).toHaveLength(all)
    })

    it('offers the mails not loaded yet where none of the loaded ones matches, and finds the match among them', async () => {
      const user = userEvent.setup()
      const { client, items } = pagedClient()
      const position = items.findIndex((item) => item.id === PHOTO)
      inRow({ client, initialList: listPage(items.slice(0, position), String(position)) })
      await user.type(field(), 'foto_baustelle')
      const none = screen.getByTestId('inbound-mail-no-match')
      await user.click(within(none).getByRole('button', { name: 'Load more' }))
      expect(await screen.findByTestId(`inbound-mail-row-${PHOTO}`)).toBeInTheDocument()
    })
  })
})
