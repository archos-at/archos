'use client'

import { Suspense, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { UserRoundPlus } from 'lucide-react'
import { ShellContent } from '@/components/shell'
import { AppSidebar } from '@/components/shell/app-sidebar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { PageHeader } from '@/components/ui/page-header'
import { ConnectorsWindow, OfficeConnectors } from '@/features/connectors'
import { CONNECTOR_FIXTURES, connectorListFixture, DIRECTORY_ENTRIES, directoryFixture } from '@/features/connectors/fixtures'
import { OfficeSwitchCard } from '@/features/organization/components/office-switch-card'
import { ORGANIZATION_SECTIONS, OrganizationNav } from '@/features/organization/components/organization-nav'
import { I18nProvider, useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { OFFICE_CONNECTORS_PAGE, OWN_CONNECTORS_PAGE } from '@/lib/connectors/pages'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorList, ConnectorView } from '@/lib/connectors/wire'
import { installConnectionHealthFake } from '../_fixtures/connection-health'
import { installInboxBadgeFake } from '../_fixtures/inbox-badge'
import { PreviewStatePicker, usePreviewState } from '../_fixtures/preview-state'
import { DevRailChats } from '../_fixtures/rail-chats'

installInboxBadgeFake(2)
installConnectionHealthFake()

const STATES = [
  'filled',
  'empty',
  'member',
  'not-allowed',
  'wants-app',
  'wants-key',
  'refuses-key',
  'loading',
  'error',
  'store-slow',
  'store-unread',
  'store-error',
  'tools-unread',
  'office',
  'office-empty',
  'office-member',
  'icons',
] as const
type PreviewState = (typeof STATES)[number]

const pausedOwn = (): ConnectorView[] =>
  connectorListFixture().connectors.map((connector) => ({ ...connector, paused: !connector.forOffice }))

const managed = (): ConnectorView[] => connectorListFixture().connectors.map((connector) => ({ ...connector, mayRemove: true }))

const LISTS: Partial<Record<PreviewState, () => ConnectorList>> = {
  empty: () => connectorListFixture({ connectors: [] }),
  member: () => connectorListFixture({ mayAddForOffice: false }),
  'tools-unread': () =>
    connectorListFixture({ connectors: [{ ...CONNECTOR_FIXTURES.notes, status: 'signed_in', toolsReadAt: null, tools: [] }] }),
  'not-allowed': () => connectorListFixture({ connectors: pausedOwn(), mayAddOwn: false, mayAddForOffice: false }),
  office: () => connectorListFixture({ connectors: managed() }),
  'office-empty': () => connectorListFixture({ connectors: [] }),
  'office-member': () => connectorListFixture({ mayAddForOffice: false }),
}

const server: { state: PreviewState | null; list: ConnectorList } = { state: null, list: connectorListFixture() }

const json = (body: unknown, status = 200): Response => Response.json(body, { status })
const refusal = (reason: string, status: number): Response => json({ error: 'Refused', details: { reason } }, status)

interface Sent {
  name?: string
  url?: string
  forOffice?: boolean
  signIn?: ConnectorView['signIn']
  clientId?: string
  key?: string
  tools?: string[]
  setting?: ToolSetting
}

const PAGE = 9
const SLOW_MS = 2500

async function directory(asked: URLSearchParams): Promise<Response> {
  if (server.state === 'store-slow') await new Promise((resolve) => setTimeout(resolve, SLOW_MS))
  if (server.state === 'store-error') return json({ error: 'Internal error' }, 500)
  if (server.state === 'store-unread') return json(directoryFixture({ entries: [], readAt: null }))
  const words = (asked.get('query') ?? '').toLowerCase()
  const offset = Number(asked.get('offset') ?? 0)
  const matches = DIRECTORY_ENTRIES.filter(({ title, description, domain }) => `${title} ${description} ${domain}`.toLowerCase().includes(words))
  const entries = matches.slice(offset, offset + PAGE).map((entry) => ({
    ...entry,
    connectorId: server.list.connectors.find((connector) => connector.url === entry.url)?.id ?? null,
  }))
  return json(directoryFixture({ entries, more: matches.length > offset + PAGE }))
}

function answer(path: string, method: string, sent: Sent, asked: URLSearchParams): Response | Promise<Response> {
  if (path === '/api/organization/connectors') return json(sent)
  if (path === '/api/connectors/directory') return directory(asked)
  if (path === '/api/connectors' && method === 'GET') {
    if (server.state === 'loading') return new Promise<Response>(() => {})
    return server.state === 'error' ? json({ error: 'Internal error' }, 500) : json(server.list)
  }
  if (path === '/api/connectors') {
    const [like] = connectorListFixture().connectors
    const held = server.list.connectors.find((one) => !sent.forOffice && !one.forOffice && one.url === sent.url)
    const connector: ConnectorView = {
      ...like,
      id: held?.id ?? crypto.randomUUID(),
      name: sent.name ?? '',
      url: sent.url ?? '',
      forOffice: sent.forOffice ?? false,
      signIn: sent.signIn ?? 'automatic',
      status: 'signed_out',
      toolsReadAt: held?.toolsReadAt ?? null,
      tools: held?.tools ?? [],
    }
    server.list = { ...server.list, connectors: [...server.list.connectors.filter((one) => one !== held), connector] }
    return json({ connector }, 201)
  }
  const [, id, action] = /^\/api\/connectors\/([^/]+)(?:\/([\w-]+))?$/.exec(path) ?? []
  const current = server.list.connectors.find((connector) => connector.id === id)
  if (!current) return json({ error: 'Not found' }, 404)
  const keep = (connector: ConnectorView): ConnectorView => {
    server.list = { ...server.list, connectors: server.list.connectors.map((one) => (one.id === id ? connector : one)) }
    return connector
  }
  if (!action) {
    server.list = { ...server.list, connectors: server.list.connectors.filter((one) => one.id !== id) }
    return new Response(null, { status: 204 })
  }
  if (action === 'settings') {
    const { tools = [], setting = 'ask' } = sent
    return json({ connector: keep({ ...current, tools: current.tools.map((tool) => (tools.includes(tool.name) ? { ...tool, setting } : tool)) }) })
  }
  const read = { toolsReadAt: new Date().toISOString(), tools: current.tools.length > 0 ? current.tools : connectorListFixture().connectors[0].tools }
  if (action === 'tools') return json({ connector: keep({ ...current, ...read }) })
  if (method === 'DELETE') return json({ connector: keep({ ...current, status: 'signed_out' }) })
  if (server.state === 'wants-app') return json({ needs: 'registered-app', signInUrl: null, connector: current })
  if (server.state === 'wants-key' && !sent.key) return json({ needs: 'key', signInUrl: null, connector: current })
  if (server.state === 'refuses-key' && sent.key) return refusal('connector-signed-out', 409)
  return json({ needs: 'none', signInUrl: null, connector: keep({ ...current, status: 'signed_in', ...read }) })
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __connectorsShim?: boolean }
  if (!w.__connectorsShim) {
    w.__connectorsShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const { pathname, searchParams } = new URL(url, window.location.origin)
      if (!/^\/api\/(organization\/)?connectors(\/|$)/.test(pathname)) return real(input, init)
      return answer(pathname, init?.method ?? 'GET', typeof init?.body === 'string' ? (JSON.parse(init.body) as Sent) : {}, searchParams)
    }
  }
}

function IconSizes(): JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      {([16, 20, 24, 32, 40] as const).map((size) => (
        <div key={size} className="flex items-center gap-4 text-sm">
          {[...Object.values(CONNECTOR_FIXTURES), { id: 'gone', name: 'gone', icon: '/api/connectors/none/icon' }].map(({ id, name, icon }) => (
            <ConnectorIcon key={id} name={name} src={icon} size={size} />
          ))}
          {size}
        </div>
      ))}
    </div>
  )
}

function OfficePreview({ canEdit }: { canEdit: boolean }): JSX.Element {
  const t = useTranslations(organizationCopy)
  return (
    <div className="flex flex-col gap-6 max-md:gap-3 lg:flex-row lg:gap-8">
      <div className="lg:w-52 lg:shrink-0">
        <OrganizationNav sections={ORGANIZATION_SECTIONS.map(({ key }) => key)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <PageHeader title={t('sections.connectors.title')} subtitle={t('sections.connectors.subtitle')} />
        <OfficeConnectors />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRoundPlus className="text-muted-foreground size-4" aria-hidden />
              {t('memberConnectors.title')}
            </CardTitle>
            <CardDescription>{t('memberConnectors.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <OfficeSwitchCard kind="memberConnectors" canEdit={canEdit} initial />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function ConnectorsPreview(): JSX.Element {
  const [state, setState] = usePreviewState(STATES)
  if (server.state !== state) {
    server.state = state
    server.list = (LISTS[state] ?? connectorListFixture)()
  }
  const office = state.startsWith('office')
  const pathname = office ? OFFICE_CONNECTORS_PAGE : OWN_CONNECTORS_PAGE
  return (
    <DevRailChats pathname={pathname}>
      <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden md:flex-row" data-testid="connectors-preview">
        <AppSidebar
          projectId={null}
          projects={[{ id: 'p-1', name: 'Wohnbau Seestadt Baufeld D12' }]}
          pathname={pathname}
          user={{ name: 'Anna Berger', email: 'a.berger@huber-architektur.at' }}
          organizationName="Huber Architektur ZT GmbH"
          authRequired={false}
          canViewOrganization
          canAccessOfficeShelf
          canAccessInbox
          showAutomation
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto max-md:pt-16">
          <ShellContent width="page" data-titled-above="">
            {/* Keyed by the state: each one is a fresh mount and a fresh load. */}
            {state === 'icons' && <IconSizes />}
            {office && <OfficePreview key={state} canEdit={state !== 'office-member'} />}
            {!office && state !== 'icons' && <ConnectorsWindow key={state} />}
            <div className="pt-16">
              <PreviewStatePicker label="State" states={STATES} value={state} onChange={setState} />
            </div>
          </ShellContent>
        </div>
      </div>
    </DevRailChats>
  )
}

export default function ConnectorsDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <Suspense fallback={null}>
        <ConnectorsPreview />
      </Suspense>
    </I18nProvider>
  )
}
