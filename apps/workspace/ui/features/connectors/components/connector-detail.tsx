'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { CirclePause, Info, MoreHorizontal, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { refreshConnectorTools, signInToConnector, signOutOfConnector } from '@/adapters/api/connectors-client'
import { Arrival } from '@/components/motion/height-arrival'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { OFFICE_CONNECTORS_PAGE } from '@/lib/connectors/pages'
import type { ConnectorView } from '@/lib/connectors/wire'
import { AGAIN_BECAUSE, type AddAgain } from '../hooks/use-adding'
import type { Connectors } from '../hooks/use-connectors'
import { leaveForSignIn } from '../lib/leave-for-sign-in'
import { problemOf, type SignInProblem } from '../lib/sign-in-problem'
import { ConnectorStatus } from './connector-status'
import { ConnectorTools, type ChangeSetting } from './connector-tools'
import { RemoveConnectorDialog } from './remove-connector-dialog'
import { SignInKeyDialog } from './sign-in-key-dialog'

export interface ConnectorDetailProps {
  connector: ConnectorView
  connectors: Pick<Connectors, 'put' | 'changeSetting' | 'drop' | 'load'>
  problem: SignInProblem | null
  onProblem: (problem: SignInProblem | null) => void
  onAddAgain: (again: AddAgain) => void
  onRemoved: () => void
  focusAfterwards: () => void
}

type Running = 'sign-in' | 'disconnect' | 'refresh'

export function ConnectorDetail({ connector, connectors, problem, onProblem, onAddAgain, onRemoved, focusAfterwards }: ConnectorDetailProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const [running, setRunning] = useState<Running | null>(null)
  const [askingKey, setAskingKey] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { id, name, status, paused, tools } = connector
  const signedIn = status === 'signed_in'
  const unread = signedIn && !paused && (problem === 'unread' || connector.toolsReadAt === null)

  const during = async (what: Running, work: () => Promise<void>): Promise<void> => {
    setRunning(what)
    try {
      await work()
    } finally {
      setRunning(null)
    }
  }

  /** Whether it failed because the connector was removed or paused in the meantime: the list says so then, and trying again would not help. */
  const caughtUpWith = (error: unknown): boolean => {
    if (!(error instanceof ApiRequestError)) return false
    const gone = error.status === 404
    if (!gone && error.reason !== 'connector-paused') return false
    if (gone) toast.error(t('errors.gone', { name }))
    void connectors.load()
    return true
  }

  const signIn = async (key?: string): Promise<void> => {
    const { needs, signInUrl, connector: now } = await signInToConnector(id, key)
    if (signInUrl) return leaveForSignIn(signInUrl)
    connectors.put(now)
    if (needs === 'none') toast.success(t('connected', { name }))
    if (needs === 'none' || needs === 'browser') return
    if (connector.forOffice) onProblem(needs)
    else onAddAgain({ connector, because: AGAIN_BECAUSE[needs] })
  }

  const startSignIn = (): void => {
    onProblem(null)
    if (connector.signIn === 'key') return setAskingKey(true)
    void during('sign-in', () =>
      signIn().catch((error: unknown) => {
        if (caughtUpWith(error)) return
        const because = problemOf(error)
        onProblem(because === 'key-refused' ? 'failed' : because)
      }),
    )
  }

  const signInWithKey = (key: string): Promise<void> =>
    signIn(key).catch((error: unknown) => {
      if (!caughtUpWith(error)) throw error
    })

  const disconnect = (): Promise<void> =>
    during('disconnect', async () => {
      try {
        connectors.put(await signOutOfConnector(id))
        toast.success(t('disconnected', { name }))
      } catch (error) {
        if (!caughtUpWith(error)) toast.error(t('errors.disconnect'))
      }
    })

  const refresh = (): Promise<void> =>
    during('refresh', async () => {
      try {
        connectors.put(await refreshConnectorTools(id))
        onProblem(null)
        toast.success(t('refreshed'))
      } catch (error) {
        if (caughtUpWith(error)) return
        toast.error(t('errors.refresh'))
        await connectors.load()
      }
    })

  const changeSetting: ChangeSetting = (names, setting) =>
    void connectors.changeSetting(connector, { tools: names, setting }).catch((error: unknown) => {
      if (!caughtUpWith(error)) toast.error(t('errors.setting'))
    })

  const more: ActionMenuEntry[] = [
    ...(signedIn && !paused
      ? [{ type: 'item' as const, id: 'refresh', label: t('actions.refresh'), icon: RefreshCw, onSelect: () => void refresh(), testId: 'connector-refresh' }]
      : []),
    ...(!connector.forOffice
      ? [
          {
            type: 'item' as const,
            id: 'remove',
            label: t('actions.remove'),
            icon: Trash2,
            variant: 'destructive' as const,
            movesFocus: true,
            onSelect: () => setRemoving(true),
            testId: 'connector-remove',
          },
        ]
      : []),
  ]

  return (
    <article className="animate-arrive flex min-w-0 flex-col gap-8" aria-labelledby="connector-name" data-testid="connector-detail">
      <header className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 max-sm:flex-col max-sm:items-stretch">
          <div className="flex min-w-0 items-center gap-3">
            <ConnectorIcon name={name} src={connector.icon} size={40} />
            <div className="min-w-0">
              <h2 id="connector-name" className="text-section font-medium text-balance [overflow-wrap:anywhere]">
                {name}
              </h2>
              <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]" data-testid="connector-address">
                {connector.url}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {signedIn ? (
              <Button variant="secondary" size="sm" loading={running === 'disconnect'} onClick={() => void disconnect()} data-testid="connector-disconnect" data-attr="connector-disconnect">
                {t('actions.disconnect')}
              </Button>
            ) : (
              !paused && (
                <Button size="sm" loading={running === 'sign-in'} onClick={startSignIn} data-testid="connector-sign-in" data-attr="connector-sign-in">
                  {t(status === 'expired' ? 'actions.signInAgain' : 'actions.signIn')}
                </Button>
              )
            )}
            {more.length > 0 && (
              <ActionMenu
                mode="dropdown"
                entries={more}
                trigger={
                  <Button variant="ghost" size="icon" loading={running === 'refresh'} aria-label={t('actions.more', { name })} data-testid="connector-more">
                    <MoreHorizontal aria-hidden />
                  </Button>
                }
              />
            )}
          </div>
        </div>
        <div className="flex max-w-prose flex-col gap-1.5">
          <ConnectorStatus connector={connector} />
          <p className="text-muted-foreground text-pretty text-sm" data-testid="connector-origin">
            {t(connector.forOffice ? 'origin.office' : 'origin.mine')}
            {connector.forOffice && connector.mayRemove && (
              <>
                {' '}
                <Button asChild variant="inline" data-testid="connector-office-manage" data-attr="connector-office-manage">
                  <Link href={OFFICE_CONNECTORS_PAGE}>
                    {t('origin.manage')}
                  </Link>
                </Button>
              </>
            )}
          </p>
        </div>
        <Arrival>
          {paused && (
            <Alert role="note" data-testid="connector-paused">
              <CirclePause aria-hidden />
              <AlertDescription className="text-foreground">{t('paused')}</AlertDescription>
            </Alert>
          )}
        </Arrival>
        <Arrival>
          {unread && (
            <Alert role="note" data-testid="connector-unread">
              <Info aria-hidden />
              <AlertDescription className="text-foreground">
                <p>{t('problem.unread', { name })}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  loading={running === 'refresh'}
                  onClick={() => void refresh()}
                  data-testid="connector-tools-reload"
                  data-attr="connector-tools-reload"
                >
                  {t('actions.refresh')}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </Arrival>
        <Arrival>
          {problem && problem !== 'unread' && !signedIn && (
            <Alert variant="warning" data-testid="connector-problem">
              <TriangleAlert aria-hidden />
              <AlertDescription className="text-foreground">{t(`problem.${problem}`, { name })}</AlertDescription>
            </Alert>
          )}
        </Arrival>
      </header>

      <section aria-labelledby="connector-tools" className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h3 id="connector-tools" className="text-section font-medium">
            {t('tools.title')}
          </h3>
          <p className="text-muted-foreground text-sm">
            {t(toolsLine(connector))}
          </p>
        </div>
        {tools.length > 0 && <ConnectorTools tools={tools} onChange={changeSetting} />}
      </section>

      <SignInKeyDialog name={name} open={askingKey} onOpenChange={setAskingKey} onSubmit={signInWithKey} focusAfterwards={focusAfterwards} />
      <RemoveConnectorDialog
        connector={connector}
        open={removing}
        onOpenChange={setRemoving}
        onRemoved={() => {
          onRemoved()
          connectors.drop(id)
        }}
        focusAfterwards={focusAfterwards}
      />
    </article>
  )
}

function toolsLine({ tools, status, toolsReadAt }: ConnectorView): string {
  if (tools.length > 0) return 'tools.description'
  if (status !== 'signed_in') return 'tools.signInFirst'
  return toolsReadAt ? 'tools.none' : 'tools.notRead'
}
