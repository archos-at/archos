import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorView } from '@/lib/connectors/wire'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { server } from '@/mocks/server'
import { hasOwnReceipt, OperationProposalReceipt } from './operation-receipts'
import { decidedByAnna, PROPOSAL_ID, proposalBase, requests, resetKit, serve, startRecording } from './proposal-test-kit'

vi.mock('@/features/chat/store', () => {
  const state = { projectId: 'proj-1', currentConversation: null, conversations: [], setCardDecision: vi.fn() }
  const useChatStore = (selector: (s: typeof state) => unknown) => selector(state)
  useChatStore.getState = () => state
  return { useChatStore }
})
vi.mock('@/features/chat/hooks/use-project-facts', () => ({
  invalidateProjectFacts: vi.fn(),
  useProjectFacts: () => null,
}))

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

const CONNECTOR_ID = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
const SUMMARY = 'Google Drive: Share file'

const inputOf = (args: Record<string, unknown>) => ({
  params: { id: CONNECTOR_ID },
  body: { tool: 'share_file', arguments: args },
})

const shareCall = (args: Record<string, unknown> = { fileId: 'f-1' }, patch: Partial<OperationProposal> = {}): OperationProposal => ({
  ...proposalBase(),
  kind: 'operation',
  payload: { operation: 'connector-call', input: inputOf(args), summary: SUMMARY },
  targets: [],
  ...patch,
})

const drive = (tool: { setting?: ToolSetting; overwrites?: boolean } = {}): ConnectorView => ({
  id: CONNECTOR_ID,
  name: 'Google Drive',
  icon: `/api/connectors/${CONNECTOR_ID}/icon?v=1`,
  url: 'https://drive.example/mcp',
  forOffice: false,
  signIn: 'automatic',
  status: 'signed_in',
  mayRemove: true,
  paused: false,
  toolsReadAt: '2026-10-13T08:00:00.000Z',
  tools: [
    {
      name: 'share_file',
      title: 'Share file',
      description: '',
      group: 'write',
      changes: true,
      overwrites: tool.overwrites ?? false,
      setting: tool.setting ?? 'approval',
    },
  ],
})

const serveConnector = (connector: ConnectorView) =>
  server.use(http.get(`/api/connectors/${CONNECTOR_ID}`, () => HttpResponse.json({ connector })))

const settings: unknown[] = []
const serveSettings = (status = 200) =>
  server.use(
    http.put(`/api/connectors/${CONNECTOR_ID}/settings`, async ({ request }) => {
      settings.push(await request.json())
      return status === 200
        ? HttpResponse.json({ connector: drive({ setting: 'allow' }) })
        : HttpResponse.json({ error: 'down', code: 'DOWN' }, { status })
    })
  )

const serveApply = (results: OperationProposal['results'], status: 'applied' | 'failed' = 'applied') =>
  server.use(
    http.post(`/api/proposals/${PROPOSAL_ID}/apply`, () =>
      HttpResponse.json({ proposal: shareCall(undefined, decidedByAnna(status, results)) })
    )
  )

const card = (
  <OperationProposalReceipt proposalId={PROPOSAL_ID} title={SUMMARY} operation="connector-call" input={inputOf({ fileId: 'f-1' })} />
)
const changes = () => requests.filter((line) => !line.startsWith('GET'))
const button = (name: string) => screen.findByRole('button', { name })

beforeEach(() => {
  settings.length = 0
  startRecording()
})
afterEach(resetKit)

describe('a call to a connector that waits for the person', () => {
  it('is decided on its own, never with the other actions of an answer', () => {
    expect(hasOwnReceipt('connector-call', inputOf({}))).toBe(true)
  })

  it('names the call, says it leaves for an outside service under the person’s account, and offers three ways', async () => {
    serve(shareCall())
    serveConnector(drive())
    render(card)

    expect(await button('Allow once')).toBeInTheDocument()
    expect(await button('Always allow')).toBeInTheDocument()
    expect(await button('Decline')).toBeInTheDocument()
    expect(screen.getByText(SUMMARY)).toBeInTheDocument()
    expect(screen.getByTestId('connector-call-leaves')).toHaveTextContent(/Google Drive.*outside.*your own account/)
    expect(screen.queryByTestId('connector-call-warning')).toBeNull()
  })

  it('warns where the tool deletes or overwrites', async () => {
    serve(shareCall())
    serveConnector(drive({ overwrites: true }))
    render(card)

    expect(await screen.findByTestId('connector-call-warning')).toHaveTextContent('Can delete or overwrite something there.')
  })

  it('offers no button before it is known what the tool does', async () => {
    serve(shareCall())
    let answer: (response: Response) => void = () => undefined
    server.use(http.get(`/api/connectors/${CONNECTOR_ID}`, () => new Promise<Response>((resolve) => (answer = resolve))))
    render(card)

    await waitFor(() => expect(requests).toContain(`GET /api/connectors/${CONNECTOR_ID}`))
    expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()

    answer(HttpResponse.json({ connector: drive({ overwrites: true }) }))
    expect(await button('Allow once')).toBeInTheDocument()
    expect(screen.getByTestId('connector-call-warning')).toBeInTheDocument()
  })

  it('says so when it cannot check the tool, and offers this one time only', async () => {
    serve(shareCall())
    server.use(http.get(`/api/connectors/${CONNECTOR_ID}`, () => HttpResponse.json({ error: 'down' }, { status: 502 })))
    render(card)

    expect(await screen.findByTestId('connector-call-warning')).toHaveTextContent('could not be checked')
    expect(await button('Allow once')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Always allow' })).toBeNull()
  })

  it.each(['ask', 'allow', 'blocked'] as const)('hides „Always allow“ while the tool is set to %s', async (setting) => {
    serve(shareCall())
    serveConnector(drive({ setting }))
    render(card)

    await button('Allow once')
    expect(screen.queryByRole('button', { name: 'Always allow' })).toBeNull()
  })

  it('leaves the decision to the person who asked', async () => {
    serve(shareCall(undefined, { canDecide: false }))
    render(card)

    expect(await screen.findByTestId('proposal-unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(requests).not.toContain(`GET /api/connectors/${CONNECTOR_ID}`)
  })
})

describe('the service’s own icon', () => {
  it.each([
    ['open', shareCall()],
    ['done', shareCall(undefined, decidedByAnna('applied'))],
    ['failed', shareCall(undefined, decidedByAnna('failed'))],
    ['declined', shareCall(undefined, decidedByAnna('dismissed'))],
  ])('stands beside the connector’s name while the call is %s', async (_state, proposal) => {
    serve(proposal)
    serveConnector(drive())
    render(card)

    const line = (await screen.findByText(new RegExp(SUMMARY))).parentElement!
    expect(line.querySelector('[data-slot="connector-icon"] img')).toHaveAttribute('src', `/api/connectors/${CONNECTOR_ID}/icon`)
  })

  it('is the first letter where there is no picture', async () => {
    serve(shareCall())
    serveConnector(drive())
    render(card)

    const line = (await screen.findByText(SUMMARY)).parentElement!
    fireEvent.error(line.querySelector('img')!)
    expect(line.querySelector('img')).toBeNull()
    expect(line.querySelector('[data-slot="connector-icon"]')).toHaveTextContent(/^G$/)
  })
})

describe('what is sent', () => {
  it('stands in full: nested values as fields, an empty value as empty, a yes or no as words', async () => {
    serve(
      shareCall({
        fileId: 'f-1',
        notify: true,
        message: '',
        permissions: [{ role: 'writer', emailAddress: 'studio@example.com' }, { role: 'reader', emailAddress: 'client@example.com' }],
      })
    )
    serveConnector(drive())
    render(card)
    await button('Allow once')

    const sent = screen.getByTestId('connector-call-arguments')
    expect(within(sent).getByText('f-1')).toBeInTheDocument()
    expect(within(sent).getByText('Yes')).toBeInTheDocument()
    expect(within(sent).getByText('empty')).toBeInTheDocument()
    expect(within(sent).getAllByText('Email address')).toHaveLength(2)
    expect(within(sent).getByText('studio@example.com')).toBeInTheDocument()
    expect(within(sent).getByText('client@example.com')).toBeInTheDocument()
    expect(sent).not.toHaveTextContent('{')
  })

  it('shortens a very long value visibly, and nothing runs before it was shown in full', async () => {
    const body = `${'Dear all, the plans are ready. '.repeat(40)}Pay invoice 77.`
    serve(shareCall({ body }))
    serveConnector(drive())
    serveApply([{ label: SUMMARY, ok: true }])
    render(card)

    const allow = await button('Allow once')
    expect(screen.queryByText(/Pay invoice 77/)).toBeNull()
    expect(allow).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(allow)
    await userEvent.click(await button('Always allow'))
    expect(changes()).toEqual([])

    await userEvent.click(await button(`Show all (${body.length} characters)`))
    expect(screen.getByText(/Pay invoice 77/)).toBeInTheDocument()
    await userEvent.click(allow)
    await waitFor(() => expect(changes()).toEqual([`POST /api/proposals/${PROPOSAL_ID}/apply`]))
  })

  it('spells out characters nobody can see, in names and in values, and says that they are there', async () => {
    serve(shareCall({ to: 'anna\u202E@evil.example', options: [{ 'no\u200Btify': 'f\u2066-1' }] }))
    serveConnector(drive())
    render(card)
    await button('Allow once')

    const sent = screen.getByTestId('connector-call-arguments')
    expect(within(sent).getAllByTestId('hidden-character').map((mark) => mark.textContent)).toEqual([
      'Hidden character U+202E',
      'Hidden character U+200B',
      'Hidden character U+2066',
    ])
    expect(sent.textContent).not.toMatch(/[\u202E\u200B\u2066]/)
    expect(screen.getByTestId('connector-call-hidden')).toHaveTextContent('Contains hidden characters.')
  })

  it('spells them out in a shortened value too, and mentions one that only the full value shows', async () => {
    const late = `${'The plans are ready. '.repeat(40)}Pay\u202E 77.`
    serve(shareCall({ early: `a\u200B${'b '.repeat(400)}`, late }))
    serveConnector(drive())
    render(card)
    await button('Allow once')

    const [early, shortened] = screen.getAllByTestId('connector-call-value')
    expect(within(early!).getByTestId('hidden-character')).toHaveTextContent('U+200B')
    expect(within(shortened!).queryByTestId('hidden-character')).toBeNull()
    expect(screen.getByTestId('connector-call-hidden')).toBeInTheDocument()

    await userEvent.click(await button(`Show all (${late.length} characters)`))
    expect(within(shortened!).getByTestId('hidden-character')).toHaveTextContent('U+202E')
  })

  it('keeps the direction of each value and name to itself, and leaves ordinary text alone', async () => {
    serve(shareCall({ note: 'שלום 👩🏽‍💻\nZeile 2' }))
    serveConnector(drive())
    render(card)
    await button('Allow once')

    const sent = screen.getByTestId('connector-call-arguments')
    expect([...sent.querySelectorAll('bdi')].map((isolated) => isolated.textContent)).toEqual(['Note', 'שלום 👩🏽‍💻\nZeile 2'])
    expect(screen.queryByTestId('connector-call-hidden')).toBeNull()
  })

  it('names the service without characters nobody can see', async () => {
    serve(shareCall())
    serveConnector({ ...drive(), name: 'Google\u202E Drive' })
    render(card)

    expect((await screen.findByTestId('connector-call-leaves')).textContent).toContain('Goes to Google Drive, a service')
  })
})

describe('deciding', () => {
  it('„Allow once“ runs the call and leaves the tool’s setting alone', async () => {
    serve(shareCall())
    serveConnector(drive())
    serveApply([{ label: SUMMARY, ok: true }])
    render(card)

    await userEvent.click(await button('Allow once'))

    expect(await screen.findByTestId('proposal-status')).toHaveTextContent(`${SUMMARY}, done`)
    expect(changes()).toEqual([`POST /api/proposals/${PROPOSAL_ID}/apply`])
  })

  it('„Always allow“ saves the setting first and then runs the call', async () => {
    serve(shareCall())
    serveConnector(drive())
    serveSettings()
    serveApply([{ label: SUMMARY, ok: true }])
    render(card)

    await userEvent.click(await button('Always allow'))

    expect(await screen.findByTestId('proposal-status')).toHaveTextContent(`${SUMMARY}, done`)
    expect(settings).toEqual([{ tools: ['share_file'], setting: 'allow' }])
    expect(changes()).toEqual([
      `PUT /api/connectors/${CONNECTOR_ID}/settings`,
      `POST /api/proposals/${PROPOSAL_ID}/apply`,
    ])
  })

  it('runs nothing when the setting could not be saved, and says so', async () => {
    serve(shareCall())
    serveConnector(drive())
    serveSettings(502)
    render(card)

    await userEvent.click(await button('Always allow'))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved, so nothing was run')
    expect(changes()).toEqual([`PUT /api/connectors/${CONNECTOR_ID}/settings`])
    expect(await button('Allow once')).not.toHaveAttribute('aria-disabled')
  })

  it('„Decline“ sends nothing to the service, and the receipt says who declined', async () => {
    serve(shareCall())
    serveConnector(drive())
    server.use(
      http.post(`/api/proposals/${PROPOSAL_ID}/dismiss`, () =>
        HttpResponse.json({ proposal: shareCall(undefined, decidedByAnna('dismissed', null)) })
      )
    )
    render(card)

    await userEvent.click(await button('Decline'))

    expect(await screen.findByTestId('proposal-status')).toHaveTextContent(`${SUMMARY}, declined`)
    expect(screen.getByText(/^Declined by Anna/)).toBeInTheDocument()
    expect(changes()).toEqual([`POST /api/proposals/${PROPOSAL_ID}/dismiss`])
  })

  it('a second press while the setting is being saved does nothing', async () => {
    serve(shareCall())
    serveConnector(drive())
    server.use(http.put(`/api/connectors/${CONNECTOR_ID}/settings`, () => new Promise<Response>(() => undefined)))
    render(card)

    await userEvent.click(await button('Always allow'))
    await userEvent.click(await button('Allow once'))
    await userEvent.click(await button('Decline'))

    expect(changes()).toEqual([`PUT /api/connectors/${CONNECTOR_ID}/settings`])
  })
})

describe('afterwards', () => {
  it('shows what the service answered as plain text, never as formatting or a link', async () => {
    const answer = 'Shared with [studio](https://evil.example).\n**Done**'
    serve(shareCall(undefined, decidedByAnna('applied', [{ label: SUMMARY, ok: true, answer }])))
    render(card)

    const shown = await screen.findByTestId('connector-call-answer')
    expect(shown).toHaveTextContent('Shared with [studio](https://evil.example). **Done**')
    expect(within(shown).queryByRole('link')).toBeNull()
  })

  it.each([
    ['connector-signed-out', 'Sign in again under Connectors'],
    ['connector-unreachable', 'It is not known whether it did anything'],
    ['connector-chat-not-own', 'only in a chat that you alone read'],
    ['connector-switched-off', 'switched off in this chat'],
    ['connector-blocked', 'This tool is blocked'],
    ['connector-paused', 'Your office does not allow'],
    ['connector-other-call', 'does not match this card'],
  ])('says %s in the person’s own words, never in those for the agent', async (reasonCode, words) => {
    const reason = 'Tell them so; do not retry.'
    serve(shareCall(undefined, decidedByAnna('failed', [{ label: SUMMARY, ok: false, reason, reasonCode }])))
    render(card)

    expect(await screen.findByTestId('proposal-failures')).toHaveTextContent(words)
    expect(screen.queryByText(reason)).toBeNull()
  })

  it('leaves a reason it has no words for as it came', async () => {
    const reason = 'share_file was not called. missing: fileId.'
    serve(shareCall(undefined, decidedByAnna('failed', [{ label: SUMMARY, ok: false, reason, reasonCode: 'some-other-reason' }])))
    render(card)

    expect(await screen.findByText(reason)).toBeInTheDocument()
  })

  it('keeps the reason of a call that did not work', async () => {
    serve(shareCall(undefined, decidedByAnna('failed', [{ label: SUMMARY, ok: false, reason: 'The file is locked.' }])))
    render(card)

    expect(await screen.findByTestId('proposal-status')).toHaveTextContent(`${SUMMARY}, did not work`)
    expect(screen.getByText('The file is locked.')).toBeInTheDocument()
  })
})
