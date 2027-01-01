'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { Plug, Plus, RotateCw, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import {
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { OWN_CONNECTORS_PAGE, ownConnectorHref } from '@/lib/connectors/pages'
import type { ConnectorView } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { useThreadSharing } from '@/shared/collaboration/thread-sharing'
import { useChatConnectors } from '../../hooks/use-chat-connectors'
import { chooseConnector, isConnectorOn, useConnectorChoices } from '../../lib/connector-choices'

type ConversationId = string | null | undefined

function SwitchMark({ on }: { on: boolean }): JSX.Element {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors duration-quick ease-out motion-reduce:transition-none',
        on ? 'bg-primary' : 'bg-input'
      )}
    >
      <span
        className={cn(
          'bg-background size-4 rounded-full shadow-sm transition-transform duration-quick ease-out motion-reduce:transition-none',
          on && 'translate-x-3'
        )}
      />
    </span>
  )
}

function ConnectorSwitch({ connector, conversationId }: { connector: ConnectorView; conversationId: ConversationId }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const on = useConnectorChoices((state) => isConnectorOn(state, conversationId, connector.id))
  const flip = async (): Promise<void> => {
    const outcome = await chooseConnector(conversationId, connector.id, !on)
    if (outcome === 'refused') toast.error(t('menu.refused'))
    if (outcome === 'not-saved') toast.error(t('menu.notSaved'))
  }
  return (
    <DropdownMenuItem
      role="menuitemcheckbox"
      aria-checked={on}
      onSelect={(event) => {
        event.preventDefault()
        void flip()
      }}
      data-testid="connector-switch"
    >
      <ConnectorIcon name={connector.name} src={connector.icon} size={20} />
      <span className="min-w-0 flex-1 truncate" title={connector.name}>
        {connector.name}
      </span>
      <SwitchMark on={on} />
    </DropdownMenuItem>
  )
}

function UnusableConnector({ connector }: { connector: ConnectorView }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  return (
    <DropdownMenuItem asChild data-testid="connector-unusable">
      <Link href={ownConnectorHref(connector.id)}>
        <ConnectorIcon name={connector.name} src={connector.icon} size={20} />
        <DropdownMenuItemText
          title={connector.name}
          hint={t(connector.paused ? 'menu.paused' : 'menu.signedOut')}
          className="[&>span]:truncate"
        />
      </Link>
    </DropdownMenuItem>
  )
}

function ConnectorEntries({ conversationId, read, load }: { conversationId: ConversationId } & ReturnType<typeof useChatConnectors>): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const [waited] = useState(read.status === 'loading')
  if (read.status === 'loading') {
    return (
      <p role="status" className="text-muted-foreground px-2.5 py-1.5 text-sm">
        {t('menu.loading')}
      </p>
    )
  }
  if (read.status === 'failed') {
    return (
      <>
        <p role="alert" className="text-muted-foreground px-2.5 py-1.5 text-sm">
          {t('menu.loadError')}
        </p>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            load()
          }}
        >
          <RotateCw aria-hidden />
          {t('menu.retry')}
        </DropdownMenuItem>
      </>
    )
  }
  const { connectors, mayAddOwn } = read
  const none = connectors.length === 0 && mayAddOwn
  const PageIcon = none ? Plus : Settings2
  return (
    <div className={cn(waited && 'animate-arrive motion-reduce:animate-none')}>
      {connectors.map((connector) =>
        connector.status === 'signed_in' && !connector.paused ? (
          <ConnectorSwitch key={connector.id} connector={connector} conversationId={conversationId} />
        ) : (
          <UnusableConnector key={connector.id} connector={connector} />
        )
      )}
      {connectors.length > 0 && <DropdownMenuSeparator />}
      <DropdownMenuItem asChild>
        <Link href={OWN_CONNECTORS_PAGE}>
          <PageIcon aria-hidden className={connectors.length > 0 ? 'mx-0.5' : undefined} />
          {t(none ? 'menu.add' : 'menu.manage')}
        </Link>
      </DropdownMenuItem>
    </div>
  )
}

export function ConnectorSwitches({ conversationId }: { conversationId: ConversationId }): JSX.Element {
  const t = useTranslations(connectorChatCopy)
  const readByOthers = useThreadSharing(conversationId) === 'shared'
  const { read, load } = useChatConnectors(conversationId)
  return (
    <DropdownMenuSub onOpenChange={(open) => open && load()}>
      <DropdownMenuSubTrigger disabled={readByOthers} className="data-[disabled]:pointer-events-none data-[disabled]:[&_svg]:opacity-50" data-testid="composer-connectors">
        <Plug aria-hidden />
        <DropdownMenuItemText
          title={t('menu.title')}
          hint={readByOthers ? t('menu.onlyAlone') : undefined}
          className={cn(readByOthers && 'text-muted-foreground')}
        />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent aria-label={t('menu.title')} className="w-64" data-testid="composer-connectors-menu">
        <ConnectorEntries conversationId={conversationId} read={read} load={load} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
