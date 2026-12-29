'use client'

import { useRef, useState, type JSX, type ReactNode, type Ref } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Cable, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PresentRows } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { OWN_CONNECTORS_PAGE, ownConnectorHref } from '@/lib/connectors/pages'
import type { ConnectorList, ConnectorView } from '@/lib/connectors/wire'
import { useAdding } from '../hooks/use-adding'
import { useConnectors } from '../hooks/use-connectors'
import { AddConnectorDialog } from './add-connector-dialog'
import { ADD_BUTTONS, AddConnectorMenu, FirstConnectorButtons } from './add-connector-ways'
import { RemoveConnectorDialog } from './remove-connector-dialog'

const rowOf = (id: string): string => `[data-connector-id="${CSS.escape(id)}"]`

/** What the office offers everybody. Signing in and the settings of the tools are each person's own. */
export function OfficeConnectors({ initial }: { initial?: ConnectorList }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const router = useRouter()
  const connectors = useConnectors(initial)
  const { list, failed, load } = connectors
  const adding = useAdding()
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef(ADD_BUTTONS)
  const offered = list?.connectors.filter((connector) => connector.forOffice) ?? []
  const mayAdd = list?.mayAddForOffice ?? false

  const added = (connector: ConnectorView): void => {
    connectors.put(connector)
    adding.close()
    toast.success(t('office.added', { name: connector.name }), {
      ...(connector.status === 'signed_in'
        ? {}
        : { action: { label: t('office.signInYourself'), onClick: () => router.push(ownConnectorHref(connector.id)) } }),
    })
  }

  const content = (): ReactNode => {
    if (!list) return failed ? <LoadError title={t('loadError')} onRetry={load} /> : <LoadingRows label={t('loading')} />
    if (offered.length === 0) {
      return (
        <EmptyState
          variant="bare"
          icon={Cable}
          title={t('office.empty.title')}
          description={t(mayAdd ? 'office.empty.description' : 'office.empty.notAllowed')}
          action={mayAdd ? <FirstConnectorButtons onStart={adding.open} /> : undefined}
          data-testid="office-connectors-empty"
        />
      )
    }
    return (
      <>
        <ul className="divide-border -my-3 flex flex-col divide-y">
          <PresentRows>
            {offered.map((connector) => (
              <OfficeConnector
                key={connector.id}
                connector={connector}
                onRemoved={() => connectors.drop(connector.id)}
                focusAfterwards={() => root.current?.focus()}
              />
            ))}
          </PresentRows>
        </ul>
        <p className="text-muted-foreground mt-6 text-sm">
          {t('office.ownSignIn')}{' '}
          <Button asChild variant="inline" data-testid="office-connectors-own" data-attr="office-connectors-own">
            <Link href={OWN_CONNECTORS_PAGE}>
              {t('office.toOwn')}
            </Link>
          </Button>
        </p>
      </>
    )
  }

  return (
    <Card ref={root} tabIndex={-1} data-testid="office-connectors">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Cable className="text-muted-foreground size-4" aria-hidden />
          {t('office.title')}
        </CardTitle>
        <CardDescription>{t('office.description')}</CardDescription>
        {mayAdd && offered.length > 0 && (
          <CardAction>
            <AddConnectorMenu onStart={adding.open} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent>{content()}</CardContent>
      {mayAdd && (
        <AddConnectorDialog
          key={adding.attempt}
          adding={adding}
          forOffice
          connectors={offered}
          onAdded={added}
          onListChanged={() => void load()}
          onOpenConnector={(id) => {
            focusNext.current = rowOf(id)
            adding.close()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            root.current?.querySelector<HTMLElement>(focusNext.current)?.focus()
            focusNext.current = ADD_BUTTONS
          }}
        />
      )}
    </Card>
  )
}

interface OfficeConnectorProps {
  ref?: Ref<HTMLLIElement>
  connector: ConnectorView
  onRemoved: () => void
  focusAfterwards: () => void
}

function OfficeConnector({ ref, connector, onRemoved, focusAfterwards }: OfficeConnectorProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const [removing, setRemoving] = useState(false)
  const { id, name, icon, url, mayRemove } = connector

  return (
    <li ref={ref} tabIndex={-1} data-connector-id={id} className="flex min-w-0 items-center gap-3 py-3" data-testid="office-connector">
      <ConnectorIcon name={name} src={icon} size={40} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={name}>
          {name}
        </p>
        <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{url}</p>
      </div>
      {mayRemove && (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground shrink-0"
            aria-label={t('office.remove', { name })}
            onClick={() => setRemoving(true)}
            data-testid="office-connector-remove"
            data-attr="office-connector-remove"
          >
            <Trash2 aria-hidden />
          </Button>
          <RemoveConnectorDialog connector={connector} open={removing} onOpenChange={setRemoving} onRemoved={onRemoved} focusAfterwards={focusAfterwards} />
        </>
      )}
    </li>
  )
}

function LoadingRows({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-label={label} className="divide-border -my-3 flex flex-col divide-y">
      {[0, 1].map((row) => (
        <div key={row} className="py-3">
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  )
}
