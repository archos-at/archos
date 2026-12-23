'use client'

import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Cable, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { PageHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { ConnectorView } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { useConnectors } from '../hooks/use-connectors'
import { problemFrom, type SignInProblem } from '../lib/sign-in-problem'
import { AddConnectorDialog, type AddConnectorStart } from './add-connector-dialog'
import { ConnectorDetail } from './connector-detail'
import { ConnectorListNav, ELSEWHERE } from './connector-list'

/** Where the list and the connector do not fit side by side, the window starts with the list. */
const ONE_PANE_QUERY = '(width < 64rem)'

const SIGN_IN_BUTTON = '[data-testid="connector-sign-in"]'
const ADD_BUTTONS = '[data-testid="add-connector-open"], [data-testid="add-connector-browse"]'

export interface ConnectorsWindowProps {
  /** Opens under "elsewhere": how the workspace is used from other programs. */
  elsewhere: ReactNode
}

interface Adding {
  open: boolean
  start: AddConnectorStart
  again: ConnectorView | null
  attempt: number
}

export function ConnectorsWindow({ elsewhere }: ConnectorsWindowProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const router = useRouter()
  const pathname = usePathname() ?? '/app/connectors'
  const params = useSearchParams()
  const onePane = useMediaQuery(ONE_PANE_QUERY)
  const connectors = useConnectors()
  const { list, failed, load } = connectors
  const [problem, setProblem] = useState<{ id: string; problem: SignInProblem } | null>(null)
  const [adding, setAdding] = useState<Adding>({ open: false, start: 'form', again: null, attempt: 0 })

  const hrefOf = useCallback((id: string | null): string => (id ? `${pathname}?connector=${encodeURIComponent(id)}` : pathname), [pathname])
  const select = useCallback((id: string | null): void => router.replace(hrefOf(id), { scroll: false }), [router, hrefOf])

  const openAdding = (start: AddConnectorStart, again: ConnectorView | null = null): void =>
    setAdding(({ attempt }) => ({ open: true, start, again, attempt: attempt + 1 }))
  const closeAdding = useCallback((): void => setAdding((current) => ({ ...current, open: false })), [])

  const connectedId = params?.get('connected') ?? null
  const returnedProblem = problemFrom(params?.get('problem') ?? null)
  const openId = params?.get('connector') ?? connectedId
  const all = list?.connectors ?? []
  const picked = all.find((connector) => connector.id === openId) ?? null
  const showsElsewhere = openId === ELSEWHERE
  const shown = picked ?? (onePane || showsElsewhere ? null : (all[0] ?? null))
  const reading = onePane && (picked !== null || showsElsewhere)

  useEffect(() => {
    if (!list || (!connectedId && !returnedProblem)) return
    const connector = list.connectors.find((one) => one.id === openId)
    if (connectedId && connector) toast.success(t('connected', { name: connector.name }), { id: 'connector-return' })
    if (returnedProblem && connector) setProblem({ id: connector.id, problem: returnedProblem })
    if (returnedProblem && !connector) toast.error(t('problem.lapsed'), { id: 'connector-return' })
    select(connector?.id ?? null)
  }, [list, connectedId, returnedProblem, openId, select, t])

  useEffect(() => {
    const cameBack = (event: PageTransitionEvent): void => {
      if (!event.persisted) return
      closeAdding()
      void load()
    }
    window.addEventListener('pageshow', cameBack)
    return () => window.removeEventListener('pageshow', cameBack)
  }, [load, closeAdding])

  const root = useRef<HTMLDivElement>(null)
  const lastRead = useRef<string | null>(null)
  const listIsBehind = useRef<boolean | null>(null)
  const readingId = reading ? openId : null
  const loaded = list !== null
  const focusIn = useCallback((selector: string): void => root.current?.querySelector<HTMLElement>(selector)?.focus(), [])
  useEffect(() => {
    if (!loaded) return
    if (readingId) {
      listIsBehind.current = listIsBehind.current !== null
      if (listIsBehind.current) focusIn('[data-testid="connectors-back"]')
    } else {
      listIsBehind.current = false
      if (lastRead.current) focusIn(`[data-connector-id="${CSS.escape(lastRead.current)}"]`)
    }
    lastRead.current = readingId
  }, [loaded, readingId, focusIn])

  const backToList = (): void => (listIsBehind.current ? router.back() : select(null))
  const mayAdd = list !== null && (list.mayAddOwn || list.mayAddForOffice)
  const ways: ActionMenuEntry[] = [
    {
      type: 'item',
      id: 'browse',
      label: t('browse'),
      hint: t('browseHint'),
      icon: Search,
      movesFocus: true,
      onSelect: () => openAdding('store'),
      testId: 'add-connector-browse',
      attr: 'add-connector-browse',
    },
    {
      type: 'item',
      id: 'own',
      label: t('addOwn'),
      hint: t('addOwnHint'),
      icon: Plus,
      movesFocus: true,
      onSelect: () => openAdding('form'),
      testId: 'add-connector-own',
      attr: 'add-connector-own',
    },
  ]
  const addMenu = (
    <ActionMenu
      mode="dropdown"
      entries={ways}
      contentClassName="w-80"
      trigger={
        <Button variant="secondary" data-testid="add-connector-open" data-attr="add-connector-open">
          <Plus aria-hidden />
          {t('add')}
        </Button>
      }
    />
  )
  const firstOnes = (
    <div className="flex flex-col items-center gap-2">
      <Button onClick={() => openAdding('store')} data-testid="add-connector-browse" data-attr="add-connector-browse">
        <Search aria-hidden />
        {t('empty.browse')}
      </Button>
      <Button
        variant="ghost"
        className="text-muted-foreground"
        onClick={() => openAdding('form')}
        data-testid="add-connector-own"
        data-attr="add-connector-own"
      >
        {t('addOwn')}
      </Button>
    </div>
  )

  const empty = (
    <EmptyState
      icon={Cable}
      title={t('empty.title')}
      description={t(mayAdd ? 'empty.description' : 'empty.notAllowed')}
      action={mayAdd ? firstOnes : undefined}
      data-testid="connectors-empty"
    />
  )

  const pane = (): ReactNode => {
    if (showsElsewhere) return elsewhere
    if (!shown) return empty
    return (
      <ConnectorDetail
        key={shown.id}
        connector={shown}
        connectors={connectors}
        problem={problem?.id === shown.id ? problem.problem : null}
        onProblem={(next) => setProblem(next && { id: shown.id, problem: next })}
        onNeedsApp={(connector) => openAdding('form', connector)}
        onRemoved={() => {
          select(null)
          root.current?.focus()
        }}
      />
    )
  }

  return (
    <div ref={root} tabIndex={-1} data-focus-start="" className="flex flex-col gap-8 max-md:gap-6" data-testid="connectors-window">
      <PageHeader
        className={cn(reading && 'hidden')}
        title={t('title')}
        subtitle={t('subtitle')}
        subtitleOnPhone
        action={
          list &&
          (mayAdd ? (
            all.length > 0 && addMenu
          ) : (
            <p className="text-muted-foreground max-w-xs text-pretty text-sm sm:text-right" data-testid="connectors-not-allowed">
              {t('addNotAllowed')}
            </p>
          ))
        }
      />
      {!list && failed && <LoadError title={t('loadError')} onRetry={load} />}
      {!list && !failed && <LoadingWindow label={t('loading')} />}
      {list && (
        <div className="grid min-w-0 items-start gap-10 lg:grid-cols-[16rem_minmax(0,1fr)] xl:gap-14">
          <div className={cn('flex min-w-0 flex-col gap-8 lg:sticky lg:top-9', reading && 'hidden')}>
            {onePane && all.length === 0 && empty}
            <ConnectorListNav connectors={all} shownId={showsElsewhere ? ELSEWHERE : (shown?.id ?? null)} hrefOf={hrefOf} replace={!onePane} />
          </div>
          {(!onePane || reading) && (
            <div className="flex min-w-0 flex-col items-stretch gap-4">
              {reading && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground -ml-2.5 self-start"
                  onClick={backToList}
                  data-testid="connectors-back"
                >
                  <ArrowLeft aria-hidden />
                  {t('backToList')}
                </Button>
              )}
              {pane()}
            </div>
          )}
        </div>
      )}
      {list && (
        <AddConnectorDialog
          key={adding.attempt}
          open={adding.open}
          onOpenChange={(open) => !open && closeAdding()}
          start={adding.start}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusIn(adding.again ? SIGN_IN_BUTTON : ADD_BUTTONS)
          }}
          onOpenConnector={(id) => {
            closeAdding()
            if (!all.some((connector) => connector.id === id)) void load()
            select(id)
          }}
          mayAddOwn={list.mayAddOwn}
          mayAddForOffice={list.mayAddForOffice}
          again={adding.again}
          onListChanged={() => void load()}
          onAdded={(connector) => {
            connectors.put(connector)
            closeAdding()
            select(connector.id)
            if (connector.status === 'signed_in') toast.success(t('connected', { name: connector.name }))
          }}
        />
      )}
    </div>
  )
}

function LoadingWindow({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-label={label} className="grid gap-10 lg:grid-cols-[16rem_minmax(0,1fr)] xl:gap-14">
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-12 w-full" />
        ))}
      </div>
      <div className="flex flex-col gap-4 max-lg:hidden">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  )
}
