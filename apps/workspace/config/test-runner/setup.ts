import { createElement } from 'react'
import { beforeAll, beforeEach, afterEach, expect, vi } from 'vitest'
import { matchBrowserEvents } from './browser-parity'
import { endCase, startCase } from './case-reset'
import { runClockAhead } from './clock-ahead'
import { refuseNetwork } from './network-guard'
import { closeThePageWhileItsGlobalsStand } from './page-close'
import { printThePageOnceReadWhilePolling } from './poll-errors'
import { resetHoverPopovers } from '../../ui/hooks/use-hover-popover'
import { draftsLeftOpen } from '../../ui/features/documents/lib/drafts-left-open'

const hasDom = typeof document !== 'undefined'
if (hasDom) {
  matchBrowserEvents()
  await import('@testing-library/jest-dom/vitest')
  const { configure, getConfig } = await import('@testing-library/dom')
  configure(({ getElementError }) => ({
    asyncUtilTimeout: 15_000,
    getElementError: printThePageOnceReadWhilePolling(getElementError, getConfig),
  }))
}

vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  AuthKitProvider: ({ children }: { children: React.ReactNode }) => children,
  SignInButton: ({ children }: { children: React.ReactNode }) => children,
  useAuth: vi.fn(() => ({
    user: null,
    organizationId: undefined,
    loading: false,
    getAuth: vi.fn(),
    signOut: vi.fn(),
  })),
  useAccessToken: vi.fn(() => ({
    accessToken: undefined,
    loading: false,
    error: undefined,
    getAccessToken: vi.fn(),
  })),
}))

vi.mock('next/font/local', () => ({
  default: ({ variable }: { variable?: string }) => ({
    className: '',
    variable: variable ?? '',
    style: { fontFamily: 'local' },
  }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT:${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` })
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    has: () => false,
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}))

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => {},
}))

vi.mock('@xyflow/react', async () => {
  const { createElement, Fragment } = await import('react')
  return {
    Position: { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' },
    Handle: () => null,
    ReactFlowProvider: ({ children }: { children: unknown }) => children,
    ReactFlow: ({
      nodes = [],
      edges = [],
      nodeTypes = {},
    }: {
      nodes?: Array<{ id: string; type: string; data: unknown }>
      edges?: Array<{ id: string; source: string; target: string }>
      nodeTypes?: Record<string, React.ComponentType<{ id: string; type: string; data: unknown }>>
    }) =>
      createElement(
        Fragment,
        null,
        ...nodes.map((n) => {
          const Comp = nodeTypes[n.type]
          return Comp
            ? createElement(
                'div',
                { key: n.id, className: 'react-flow__node', 'data-id': n.id },
                createElement(Comp, { id: n.id, type: n.type, data: n.data }),
              )
            : null
        }),
        ...edges.map((e) =>
          createElement('div', { key: e.id, className: 'react-flow__edge', 'data-id': e.id, 'data-source': e.source, 'data-target': e.target }),
        ),
      ),
    useNodesInitialized: () => true,
    useUpdateNodeInternals: () => () => {},
    useReactFlow: () => ({
      getNodes: () => [],
      getNodesBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
      setViewport: () => {},
    }),
  }
})

if (hasDom) {
  vi.mock('@/features/a2ui/renderer', async () => {
    const loaded = await import('@/features/a2ui/react-catalog')
    return { useRenderer: () => loaded }
  })
}

const createSvgIcon = (props: Record<string, unknown>, testId: string) => {
  const {
    className,
    role,
    width,
    height,
    style,
    color,
    'aria-label': ariaLabel,
    'aria-hidden': ariaHidden,
  } = props

  return createElement('svg', {
    className,
    role,
    width,
    height,
    style,
    color,
    'aria-label': ariaLabel,
    'aria-hidden': ariaHidden,
    'data-testid': testId,
  })
}

vi.mock('@nv-brand-assets/react-icons', () => ({
  NvidiaGUIIcon: (props: Record<string, unknown>) =>
    createSvgIcon(props, 'mock-nvidia-gui-icon'),
}))
vi.mock('@nv-brand-assets/react-marketing-icons', () => ({
  NvidiaMarketingIcon: (props: Record<string, unknown>) =>
    createSvgIcon(props, 'mock-nvidia-marketing-icon'),
}))

refuseNetwork()
closeThePageWhileItsGlobalsStand()
runClockAhead(Number(process.env.SPEC_CLOCK_AHEAD_DAYS ?? 0), expect.getState().testPath)

beforeAll(refuseNetwork)

beforeEach(startCase)

afterEach(() => {
  endCase()
  resetHoverPopovers()
  draftsLeftOpen.clear()
})
