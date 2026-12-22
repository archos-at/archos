import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppBridge, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import { App } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { Client, InMemoryTransport, type CallToolResult } from '@modelcontextprotocol/client'

vi.mock('@/lib/agent-api/dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agent-api/dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('@/lib/agent-api/telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { callOperation } from '@/lib/agent-api/dispatch'
import { buildMcpServer } from '@/lib/agent-api/mcp-server'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { HostFrame } from '../host/host-app'
import { ProposalCardView } from './ProposalCardApp'
import { PRODUCT_NAME } from '@/lib/brand'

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
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'client_claude', scopes: [], session }

const ID = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const proposal = (status: 'proposed' | 'applied') => ({
  id: ID,
  kind: 'operation',
  projectId: null,
  status,
  proposedByKind: 'piloti',
  onBehalfOf: 'user_anna',
  onBehalfOfName: 'Anna Berger',
  originConversationId: null,
  originMessageId: null,
  createdAt: '2026-10-27T09:12:00.000Z',
  decidedBy: status === 'applied' ? 'user_anna' : null,
  decidedByName: status === 'applied' ? 'Anna Berger' : null,
  decidedAt: status === 'applied' ? '2026-10-27T09:20:00.000Z' : null,
  results: status === 'applied' ? [{ label: 'folder-rename', ok: true }] : null,
  canDecide: status === 'proposed',
  payload: { operation: 'folder-rename', summary: 'Rename the folder „Pläne alt“ to „Archiv 2025“', input: { params: { id: 'p-1' } } },
  targets: [{ type: 'folder', id: 'f-1', name: 'Pläne alt' }],
})

function Card({ result, app, hostContext }: { result: CallToolResult | null; app: Parameters<typeof ProposalCardView>[0]['app']; hostContext: McpUiHostContext | undefined }) {
  return (
    <HostFrame name="proposal-card" hostContext={hostContext}>
      <ProposalCardView result={result} app={app} />
    </HostFrame>
  )
}

const HOST: McpUiHostContext = {
  theme: 'dark',
  locale: 'de-AT',
  styles: { variables: { '--color-background-primary': 'light-dark(#fff, #262624)', '--color-text-primary': 'light-dark(#141413, #faf9f5)' } as never },
}

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

afterEach(() => {
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

async function connect() {
  const [doorSide, hostClientSide] = InMemoryTransport.createLinkedPair()
  const door = buildMcpServer(outside)
  await door.connect(doorSide)
  const client = new Client({ name: 'spec-host', version: '1.0.0' })
  await client.connect(hostClientSide)

  const contexts: string[] = []
  const bridge = new AppBridge(client, { name: 'spec-host', version: '1.0.0' }, { serverTools: {}, updateModelContext: { text: {} } }, { hostContext: HOST })
  bridge.onupdatemodelcontext = async (params) => {
    const text = params.content?.find((item) => item.type === 'text')
    if (text && 'text' in text) contexts.push(text.text)
    return {}
  }
  const initialized = new Promise<void>((settle) => {
    bridge.oninitialized = () => settle()
  })
  const [hostSide, viewSide] = InMemoryTransport.createLinkedPair()
  await bridge.connect(hostSide)

  const app = new App({ name: 'proposal-card', version: '1.0.0' }, { availableDisplayModes: ['inline'] }, { autoResize: false })
  let delivered: CallToolResult | null = null
  app.ontoolresult = (params) => {
    delivered = params as CallToolResult
  }
  await app.connect(viewSide)
  await initialized
  return { client, bridge, app, contexts, delivered: () => delivered }
}

function serveProposal(initial: 'proposed' | 'applied') {
  let state: 'proposed' | 'applied' = initial
  vi.mocked(callOperation).mockReset().mockImplementation(async (op) => {
    if (op.name === 'proposal-apply') state = 'applied'
    return { status: 200, ok: true, body: { proposal: proposal(state) } }
  })
  return { decideElsewhere: () => (state = 'applied') }
}

const calledOperations = () => vi.mocked(callOperation).mock.calls.map(([op]) => op.name)

describe('the proposal card in a host', () => {
  it('draws proposal-get’s result in the host’s theme and language, and a press applies it through the door as the person', async () => {
    serveProposal('proposed')
    const { client, bridge, app, contexts, delivered } = await connect()

    const result = (await client.callTool({ name: 'proposal-get', arguments: { params: { id: ID } } })) as CallToolResult
    await bridge.sendToolResult(result)
    await waitFor(() => expect(delivered()).not.toBeNull())

    render(<Card result={delivered()} hostContext={app.getHostContext()} app={app} />)
    await waitFor(() => {
      expect(screen.getByText('Rename the folder „Pläne alt“ to „Archiv 2025“')).toBeInTheDocument()
      expect(screen.getByText('Übernehmen?')).toBeInTheDocument()
    })
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--background')).toBe('var(--color-background-primary)')
    expect(document.documentElement.style.getPropertyValue('--foreground')).toBe('var(--color-text-primary)')
    expect(document.documentElement.style.getPropertyValue('--muted-foreground')).toBe('')

    await waitFor(() => expect(calledOperations().length).toBeGreaterThanOrEqual(2))
    expect(new Set(calledOperations())).toEqual(new Set(['proposal-get']))
    await act(async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    })

    expect(await screen.findByText('Die Aktion wurde ausgeführt.')).toBeInTheDocument()
    const apply = vi.mocked(callOperation).mock.calls.find(([op]) => op.name === 'proposal-apply')
    expect(apply?.[1]).toEqual({ params: { id: ID }, body: {} })
    expect(apply?.[2]).toBe(session)
    await waitFor(() =>
      expect(contexts).toEqual([`${PRODUCT_NAME} proposal ${ID} is applied by Anna Berger; it is no longer open; do not apply or dismiss it.`]),
    )

    await app.close()
    await bridge.close()
    await client.close()
  })

  it('shows a replayed result that was decided since as decided, and tells the model it is no longer open', async () => {
    const server = serveProposal('proposed')
    const { client, bridge, app, contexts, delivered } = await connect()
    const result = (await client.callTool({ name: 'proposal-get', arguments: { params: { id: ID } } })) as CallToolResult
    server.decideElsewhere()
    await bridge.sendToolResult(result)
    await waitFor(() => expect(delivered()).not.toBeNull())

    render(<Card result={delivered()} hostContext={app.getHostContext()} app={app} />)
    expect(await screen.findByText('Die Aktion wurde ausgeführt.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Übernehmen' })).toBeNull()
    expect(calledOperations()).not.toContain('proposal-apply')
    await waitFor(() => expect(contexts).toEqual([expect.stringContaining(`${ID} is applied`)]))

    await app.close()
    await bridge.close()
    await client.close()
  })
})
