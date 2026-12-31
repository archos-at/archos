'use client'

import { useRef, useState, type JSX } from 'react'
import { Plus, Server } from 'lucide-react'
import { listFileServers } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServersView } from '@/lib/file-server/wire'
import { useLoaded } from '../hooks/use-loaded'
import { useOfficeEvents } from '../hooks/use-office-events'
import { kindsOffered } from '../lib/installer'
import { ConnectDialog } from './connect-dialog'
import { MatchingCard } from './matching-card'
import { OpenInvitations } from './open-invitations'
import { ServerCard } from './server-card'

const READ_EVERY_MS = 15_000

/** The office's own servers: connect one, see how it is, and say which of its folders belong to which project. */
export function OfficeFileServers({ initial = null }: { initial?: FileServersView | null }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { data, problem, reload, replace } = useLoaded('servers', listFileServers, { initial, everyMs: READ_EVERY_MS })
  useOfficeEvents(reload)
  const [connecting, setConnecting] = useState<FileServersView | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const matching = useRef<HTMLDivElement>(null)

  if (!data) {
    return problem ? <LoadError title={t('loadError')} onRetry={reload} /> : <Skeleton role="status" aria-label={t('loading')} className="h-48 w-full" />
  }
  const connect = kindsOffered(data).length > 0 ? (): void => setConnecting(data) : null
  const openLinks = <OpenInvitations open={data.invitations} onChanged={reload} />
  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-6 outline-none!" data-testid="office-file-servers">
      {data.servers.length === 0 ? (
        <>
          <Card>
            <CardContent>
              <EmptyState
                variant="bare"
                icon={Server}
                title={t('intro.title')}
                description={t('intro.description')}
                action={
                  connect ? (
                    <Button type="button" onClick={connect} data-attr="file-server-connect-start" data-testid="file-server-connect-start">
                      {t('intro.connect')}
                    </Button>
                  ) : (
                    <p className="text-muted-foreground max-w-prose text-sm text-pretty" data-testid="file-server-not-offered">
                      {t('intro.notOffered')}
                    </p>
                  )
                }
                data-testid="file-server-intro"
              />
            </CardContent>
          </Card>
          {openLinks}
        </>
      ) : (
        <>
          {data.servers.map((server) => (
            <ServerCard
              key={server.id}
              server={server}
              onConnect={connect}
              onDisconnected={reload}
              onRemoved={() => {
                replace({ ...data, servers: data.servers.filter(({ id }) => id !== server.id) })
                root.current?.focus()
                void reload()
              }}
            />
          ))}
          {openLinks}
          <MatchingCard ref={matching} servers={data.servers} picked={picked} onPick={setPicked} onChanged={reload} />
          {connect && (
            <Button type="button" variant="ghost" className="text-muted-foreground -mt-2 self-start" onClick={connect} data-attr="file-server-connect-another" data-testid="file-server-connect-another">
              <Plus aria-hidden />
              {t('connectAnother')}
            </Button>
          )}
        </>
      )}
      <WhileOpen value={connecting}>
        {(before, open) => (
          <ConnectDialog
            open={open}
            before={before}
            onClose={() => {
              setConnecting(null)
              void reload()
            }}
            onConnected={replace}
            onArrived={({ id }) => {
              setPicked(id)
              root.current?.scrollIntoView({ block: 'start' })
              matching.current?.focus({ preventScroll: true })
            }}
          />
        )}
      </WhileOpen>
    </div>
  )
}
