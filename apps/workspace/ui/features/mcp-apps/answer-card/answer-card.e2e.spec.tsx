import { act, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppBridge, getToolUiResourceUri, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import { App } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { Client, InMemoryTransport, type CallToolResult } from '@modelcontextprotocol/client'

vi.mock('@/lib/agent-api/dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agent-api/dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('@/lib/agent-api/telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { callOperation } from '@/lib/agent-api/dispatch'
import { ANSWER_CARD_URI } from '@/lib/agent-api/catalog/app-views'
import { buildMcpServer } from '@/lib/agent-api/mcp-server'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import type { AskState, AskView } from '@/lib/agent-asks/ask-wire'
import { PRODUCT_NAME } from '@/lib/brand'
import { APP_INFO, AnswerCardFrame } from './AnswerCardApp'

const session = {
  userId: 'user_anna',
  email: 'anna@example.test',
  name: 'Anna Berger',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', clientId: 'client_claude', scopes: [], session }

const ASK_ID = '2b5c8d1e-3f4a-4b6c-8d7e-9f0a1b2c3d4e'
const PROJECT = '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f'
const THREAD = 's_11111111_1111_4111_8111_111111111111'
const CITED = `https://app.example.test/app/projects/${PROJECT}/chat?session=${THREAD}&cite=abc`

const ANSWER = [
  'In Gebäudeklasse 4 sind die Wände des Treppenhauses in REI 90 auszuführen [1].',
  '',
  'Die Fluchtweglänge beträgt höchstens 40 m [2]. Wien erklärt die Ausgabe für verbindlich (citation not verified).',
  '',
  '## Sources',
  '',
  `[1] OIB-Richtlinie 2, Pkt. 3.9.1 — ${CITED}`,
  '[2] Brandschutzkonzept, S. 4 — https://app.example.test/x',
].join('\n')

const ask = (state: AskState): AskView => ({
  id: ASK_ID,
  conversationId: THREAD,
  projectId: PROJECT,
  state,
  question: 'Welche Feuerwiderstandsklasse brauchen die Treppenhauswände?',
  reason: null,
  answer:
    state === 'completed'
      ? {
          messageId: 'm-1',
          text: ANSWER,
          sources: [
            {
              documentId: 'oib-2',
              name: 'OIB-Richtlinie 2',
              number: 1,
              page: 12,
              clause: '3.9.1',
              kind: 'building_law',
              url: CITED,
              citation: 'OIB-Richtlinie 2, Pkt. 3.9.1',
              excerpt: 'Wände von Treppenhäusern müssen in Gebäudeklasse 4 REI 90 und A2 entsprechen.',
            },
          ],
          confidence: { level: 'medium', reason: 'Die Fluchtweglänge stammt aus dem Konzept.' },
        }
      : null,
  documents: [],
  createdAt: '2026-12-09T09:00:00.000Z',
  updatedAt: '2026-12-09T09:00:30.000Z',
  endedAt: state === 'completed' ? '2026-12-09T09:00:30.000Z' : null,
  pollAfterSeconds: state === 'completed' ? null : 5,
})

const HOST: McpUiHostContext = { theme: 'light', locale: 'de-AT' }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

afterEach(() => {
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

async function connect() {
  const [doorSide, hostClientSide] = InMemoryTransport.createLinkedPair()
  const door = buildMcpServer(outside, 'search')
  await door.connect(doorSide)
  const client = new Client({ name: 'spec-host', version: '1.0.0' })
  await client.connect(hostClientSide)

  const contexts: string[] = []
  const opened: string[] = []
  const bridge = new AppBridge(
    client,
    { name: 'spec-host', version: '1.0.0' },
    { serverTools: {}, updateModelContext: { text: {} }, openLinks: {} },
    { hostContext: HOST },
  )
  bridge.onupdatemodelcontext = async (params) => {
    const text = params.content?.find((item) => item.type === 'text')
    if (text && 'text' in text) contexts.push(text.text)
    return {}
  }
  bridge.onopenlink = async ({ url }) => {
    opened.push(url)
    return {}
  }
  const initialized = new Promise<void>((settle) => {
    bridge.oninitialized = () => settle()
  })
  const [hostSide, viewSide] = InMemoryTransport.createLinkedPair()
  await bridge.connect(hostSide)

  const app = new App(APP_INFO, { availableDisplayModes: ['inline'] }, { autoResize: false })
  let delivered: CallToolResult | null = null
  app.ontoolresult = (params) => {
    delivered = params as CallToolResult
  }
  await app.connect(viewSide)
  await initialized
  const close = async () => {
    await app.close()
    await bridge.close()
    await client.close()
  }
  return { client, bridge, app, contexts, opened, delivered: () => delivered, close }
}

const calledOperations = () => vi.mocked(callOperation).mock.calls.map(([op]) => op.name)

describe('the answer card in a host', () => {
  it('is the view agent-ask-create and agent-ask-get link to', async () => {
    const { client, close } = await connect()
    const { tools } = await client.listTools()
    for (const name of ['agent-ask-create', 'agent-ask-get']) {
      const tool = tools.find((entry) => entry.name === name)
      expect(tool && getToolUiResourceUri(tool), name).toBe(ANSWER_CARD_URI)
    }
    await close()
  })

  it('draws the answer with numbered markers, the sources with their passage, the confidence, and opens a source through the host', async () => {
    vi.mocked(callOperation).mockReset().mockResolvedValue({ status: 200, ok: true, body: ask('completed') })
    const { client, bridge, app, opened, delivered, close } = await connect()

    const result = (await client.callTool({
      name: 'agent-ask-create',
      arguments: { body: { question: 'Welche Feuerwiderstandsklasse?', projectId: PROJECT } },
    })) as CallToolResult
    await bridge.sendToolResult(result)
    await waitFor(() => expect(delivered()).not.toBeNull())

    render(<AnswerCardFrame result={delivered()} hostContext={app.getHostContext()} app={app} />)
    expect(await screen.findByText(`Antwort von ${PRODUCT_NAME}`)).toBeInTheDocument()
    const text = screen.getByTestId('answer-text')
    expect(text).toHaveTextContent('In Gebäudeklasse 4 sind die Wände des Treppenhauses in REI 90 auszuführen')
    expect(text).not.toHaveTextContent('Sources')
    expect(within(text).getByTestId('answer-cite-1')).toHaveTextContent('1')
    expect(within(text).getByTestId('answer-cite-2')).toHaveTextContent('2')
    expect(within(text).getByTestId('answer-unverified-citation')).toHaveTextContent('Beleg nicht verifiziert')
    expect(text).not.toHaveTextContent('citation not verified')

    const sources = screen.getAllByTestId('answer-source')
    expect(sources).toHaveLength(2)
    expect(sources[0]).toHaveTextContent('OIB-Richtlinie 2, Pkt. 3.9.1')
    expect(sources[0]).toHaveTextContent('Baurecht & Richtlinien')
    expect(sources[1]).toHaveTextContent('Brandschutzkonzept, S. 4')
    expect(screen.getByText('Einschätzung: mittel')).toBeInTheDocument()

    await act(async () => {
      await userEvent.click(within(sources[0] as HTMLElement).getByTestId('answer-passage-toggle'))
    })
    expect(screen.getByText('Wände von Treppenhäusern müssen in Gebäudeklasse 4 REI 90 und A2 entsprechen.')).toBeInTheDocument()

    await act(async () => {
      await userEvent.click(within(text).getByTestId('answer-cite-1'))
    })
    await waitFor(() => expect(opened).toEqual([CITED]))
    expect(calledOperations()).toEqual(['agent-ask-create'])
    await close()
  })

  it('follows an answer still in the works through agent-ask-get, then tells the model it is shown', async () => {
    let reads = 0
    vi.mocked(callOperation).mockReset().mockImplementation(async (op) => {
      if (op.name === 'agent-ask-get') reads += 1
      return { status: 200, ok: true, body: ask(op.name === 'agent-ask-get' && reads >= 2 ? 'completed' : 'working') }
    })
    const { bridge, app, contexts, delivered, close } = await connect()
    await bridge.sendToolResult({ content: [{ type: 'text', text: '' }], structuredContent: { ...ask('working') } })
    await waitFor(() => expect(delivered()).not.toBeNull())

    render(<AnswerCardFrame result={delivered()} hostContext={app.getHostContext()} app={app} />)
    expect(screen.getByTestId('answer-working')).toHaveTextContent(`${PRODUCT_NAME} arbeitet an der Antwort …`)
    expect(await screen.findByTestId('answer-text', {}, { timeout: 3_000 })).toBeInTheDocument()
    expect(screen.queryByTestId('answer-working')).toBeNull()

    const get = vi.mocked(callOperation).mock.calls.find(([op]) => op.name === 'agent-ask-get')
    expect(get?.[1]).toMatchObject({ params: { id: ASK_ID }, query: { waitSeconds: 25 } })
    expect(get?.[2]).toBe(session)
    await waitFor(() => expect(contexts).toEqual([expect.stringContaining(`${PRODUCT_NAME} answered ask ${ASK_ID}`)]))
    expect(contexts[0]).toContain('Do not restate it.')
    await close()
  })

  it('says why an ask ended without an answer', async () => {
    vi.mocked(callOperation).mockReset()
    const { bridge, app, delivered, close } = await connect()
    await bridge.sendToolResult({
      content: [{ type: 'text', text: '' }],
      structuredContent: { ...ask('rejected'), reason: 'The organization’s model budget is spent.' },
    })
    await waitFor(() => expect(delivered()).not.toBeNull())

    render(<AnswerCardFrame result={delivered()} hostContext={app.getHostContext()} app={app} />)
    expect(await screen.findByTestId('answer-ended')).toHaveTextContent(`${PRODUCT_NAME} hat die Frage nicht angenommen.`)
    expect(screen.getByText('The organization’s model budget is spent.')).toBeInTheDocument()
    expect(callOperation).not.toHaveBeenCalled()
    await close()
  })
})
