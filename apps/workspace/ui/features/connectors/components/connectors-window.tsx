'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Cable } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { PageHeader } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { OWN_CONNECTORS_PAGE } from '@/lib/connectors/pages'
import { cn } from '@/lib/utils'
import { AGAIN_BECAUSE, useAdding } from '../hooks/use-adding'
import { useConnectors } from '../hooks/use-connectors'
import { problemFrom, type SignInProblem } from '../lib/sign-in-problem'
import { AddConnectorDialog } from './add-connector-dialog'
import { ADD_BUTTONS, AddConnectorMenu, FirstConnectorButtons } from './add-connector-ways'
import { ConnectorDetail } from './connector-detail'
import { ConnectorListNav } from './connector-list'

/** Where the list and the connector do not fit side by side, the window starts with the list. */
const ONE_PANE_QUERY = '(width < 64rem)'

const SIGN_IN_BUTTON = '[data-testid="connector-sign-in"]'

export function ConnectorsWindow(): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const router = useRouter()
  const pathname = usePathname() ?? OWN_CONNECTORS_PAGE
  const params = useSearchParams()
  const onePane = useMediaQuery(ONE_PANE_QUERY)
  const connectors = useConnectors()
  const { list, failed, load } = connectors
  const [problem, setProblem] = useState<{ id: string; problem: SignInProblem } | null>(null)
  const adding = useAdding()
  const { open: openAdding, close: closeAdding } = adding

  const hrefOf = useCallback((id: string | null): string => (id ? `${pathname}?connector=${encodeURIComponent(id)}` : pathname), [pathname])
  const select = useCallback((id: string | null): void => router.replace(hrefOf(id), { scroll: false }), [router, hrefOf])

  const connectedId = params?.get('connected') ?? null
  const returnedProblem = problemFrom(params?.get('problem') ?? null)
  const openId = params?.get('connector') ?? connectedId
  const all = list?.connectors ?? []
  const picked = all.find((connector) => connector.id === openId) ?? null
  const shown = picked ?? (onePane ? null : (all[0] ?? null))
  const reading = onePane && picked !== null
  const openFromList = (id: string): void => (onePane && !reading ? router.push(hrefOf(id), { scroll: false }) : select(id))

  useEffect(() => {
    if (!list || (!connectedId && !returnedProblem)) return
    const connector = list.connectors.find((one) => one.id === openId)
    if (connectedId && connector) toast.success(t('connected', { name: connector.name }), { id: 'connector-return' })
    if (returnedProblem === 'app-refused' && connector && !connector.forOffice) openAdding('form', { connector, because: AGAIN_BECAUSE[returnedProblem] })
    else if (returnedProblem && connector) setProblem({ id: connector.id, problem: returnedProblem })
    if (returnedProblem && !connector) toast.error(t(returnedProblem === 'lapsed' ? 'problem.lapsed' : 'errors.signIn'), { id: 'connector-return' })
    select(connector?.id ?? null)
  }, [list, connectedId, returnedProblem, openId, select, openAdding, t])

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
      if (!lastRead.current) listIsBehind.current = listIsBehind.current !== null
      if (listIsBehind.current) focusIn('[data-testid="connectors-back"]')
    } else {
      listIsBehind.current = false
      if (lastRead.current) focusIn(`[data-connector-id="${CSS.escape(lastRead.current)}"]`)
    }
    lastRead.current = readingId
  }, [loaded, readingId, focusIn])

  const backToList = (): void => (listIsBehind.current ? router.back() : select(null))
  const mayAdd = list?.mayAddOwn ?? false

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
            all.length > 0 && <AddConnectorMenu onStart={adding.open} />
          ) : (
            <p className="text-muted-foreground max-w-xs text-pretty text-sm sm:text-right" data-testid="connectors-not-allowed">
              {t('addNotAllowed')}
            </p>
          ))
        }
      />
      {!list && failed && <LoadError title={t('loadError')} onRetry={load} />}
      {!list && !failed && <LoadingWindow label={t('loading')} />}
      {list && all.length === 0 && (
        <EmptyState
          icon={Cable}
          title={t('empty.title')}
          description={t(mayAdd ? 'empty.description' : 'empty.notAllowed')}
          action={mayAdd ? <FirstConnectorButtons onStart={adding.open} /> : undefined}
          data-testid="connectors-empty"
        />
      )}
      {all.length > 0 && (
        <div className="grid min-w-0 items-start gap-10 lg:grid-cols-[16rem_minmax(0,1fr)] xl:gap-14">
          <div className={cn('flex min-w-0 flex-col gap-8 lg:sticky lg:top-9', onePane && 'animate-arrive', reading && 'hidden')}>
            <ConnectorListNav connectors={all} shownId={shown?.id ?? null} hrefOf={hrefOf} replace={!onePane} />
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
              {shown && (
                <ConnectorDetail
                  key={shown.id}
                  connector={shown}
                  connectors={connectors}
                  problem={problem?.id === shown.id ? problem.problem : null}
                  onProblem={(next) => setProblem(next && { id: shown.id, problem: next })}
                  onAddAgain={(again) => openAdding('form', again)}
                  onRemoved={() => select(null)}
                  focusAfterwards={() => root.current?.focus()}
                />
              )}
            </div>
          )}
        </div>
      )}
      {mayAdd && (
        <AddConnectorDialog
          key={adding.attempt}
          adding={adding}
          forOffice={false}
          connectors={all}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusIn(adding.again ? SIGN_IN_BUTTON : ADD_BUTTONS)
          }}
          onOpenConnector={(id) => {
            closeAdding()
            openFromList(id)
          }}
          onListChanged={() => void load()}
          onAdded={(connector) => {
            connectors.put(connector)
            closeAdding()
            openFromList(connector.id)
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
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-4 w-24" />
        <div className="flex flex-col gap-0.5">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-13 w-full" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4 max-lg:hidden">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  )
}
