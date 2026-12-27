import { http, HttpResponse } from 'msw'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorView } from '@/lib/connectors/wire'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { server } from '@/mocks/server'
import { decidedByAnna, PROPOSAL_ID, proposalBase } from './proposal-test-kit'

export type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

export const CONNECTOR_ID = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
export const SUMMARY = 'Google Drive: Share file'

export const inputOf = (args: Record<string, unknown>) => ({
  params: { id: CONNECTOR_ID },
  body: { tool: 'share_file', arguments: args },
})

export const shareCall = (args: Record<string, unknown> = { fileId: 'f-1' }, patch: Partial<OperationProposal> = {}): OperationProposal => ({
  ...proposalBase(),
  kind: 'operation',
  payload: { operation: 'connector-call', input: inputOf(args), summary: SUMMARY },
  targets: [],
  ...patch,
})

export const drive = (tool: { setting?: ToolSetting; overwrites?: boolean } = {}): ConnectorView => ({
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

export const serveConnector = (connector: ConnectorView) =>
  server.use(http.get(`/api/connectors/${CONNECTOR_ID}`, () => HttpResponse.json({ connector })))

export const settings: unknown[] = []
export const serveSettings = (status = 200) =>
  server.use(
    http.put(`/api/connectors/${CONNECTOR_ID}/settings`, async ({ request }) => {
      settings.push(await request.json())
      return status === 200
        ? HttpResponse.json({ connector: drive({ setting: 'allow' }) })
        : HttpResponse.json({ error: 'down', code: 'DOWN' }, { status })
    })
  )

export const serveApply = (results: OperationProposal['results'], status: 'applied' | 'failed' = 'applied') =>
  server.use(
    http.post(`/api/proposals/${PROPOSAL_ID}/apply`, () =>
      HttpResponse.json({ proposal: shareCall(undefined, decidedByAnna(status, results)) })
    )
  )
