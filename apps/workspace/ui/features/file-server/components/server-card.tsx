'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Server, TriangleAlert } from 'lucide-react'
import { listServerCopies } from '@/adapters/api/file-server-client'
import { Arrival } from '@/components/motion/height-arrival'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatMomentNamingToday } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useLoaded } from '../hooks/use-loaded'
import { howManyToDelete } from '../lib/copies-to-delete'
import { minutesLeft, readingPercent, readingStage, type ReadingSeen } from '../lib/reading'
import { AskIt } from './ask-it'
import { DisconnectDialog } from './disconnect-dialog'
import { RemoveServerDialog } from './remove-server-dialog'
import { ServerDetails } from './server-details'
import { UpdateLine } from './update-line'

export interface ServerCardProps {
  server: FileServerView
  /** Null where no program is offered to connect one with. */
  onConnect: (() => void) | null
  onDisconnected: () => unknown
  onRemoved: () => unknown
}

export function ServerCard({ server, onConnect, onDisconnected, onRemoved }: ServerCardProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [asking, setAsking] = useState<'disconnect' | 'remove' | null>(null)
  const close = (): void => setAsking(null)
  const { name, connected, signedOff, folders, reading } = server
  const copied = useLoaded(`copies:${server.id}:${signedOff}`, (signal) => listServerCopies(server.id, signal))
  const going = connected && reading !== null && readingStage(reading) === 'going'
  const standing = useRef<HTMLDivElement>(null)
  useHeightGlide(standing, connected ? 'live' : signedOff ? 'signed-off' : 'away')
  return (
    <Card className="relative gap-0 pt-4 pb-1" data-testid="file-server" data-server-id={server.id}>
      <div className="flex items-start gap-4 px-6">
        <span className="bg-desk text-muted-foreground rounded-control flex size-10 shrink-0 items-center justify-center max-sm:hidden" aria-hidden>
          <Server className="size-5" strokeWidth={1.6} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div ref={standing} className="flex flex-col gap-1">
          <p className="flex min-h-5 flex-wrap items-center gap-x-2.5 pr-20 text-sm" role="status" data-testid="file-server-state">
            <span className="font-medium [overflow-wrap:anywhere]">{name}</span>
            <span className={cn('inline-flex items-center gap-1.5', connected ? 'text-muted-foreground' : 'text-foreground')}>
              <span className={cn('size-2 rounded-full', connected ? 'bg-success' : 'bg-warning')} aria-hidden />
              {connected ? t('server.live') : t(signedOff ? 'server.signedOff' : 'server.away', { since: formatMomentNamingToday(server.lastSeenAt, locale) })}
            </span>
          </p>
          {connected ? (
            <>
              <Facts server={server} />
              <UpdateLine update={server.update} onDownload={onConnect} />
              {folders.length === 0 && (
                <p className="text-meta text-pretty">{t('server.chooseFolders')} <AskIt server={server} about="folders" /></p>
              )}
            </>
          ) : (
            <p className="text-meta text-muted-foreground text-pretty" data-testid="file-server-away-hint">
              {t(signedOff ? 'server.signedOffHint' : 'server.awayHint')} {!signedOff && <AskIt server={server} about="away" />}
            </p>
          )}
          {signedOff && onConnect && (
            <Button type="button" variant="secondary" size="sm" className="mt-2 self-start" onClick={onConnect} data-attr="file-server-connect-again" data-testid="file-server-connect-again">
              {t('server.connectAgain')}
            </Button>
          )}
          {connected && folders.map(
            ({ name: folder, problem }) =>
              problem && (
                <p key={folder} className="text-meta flex items-start gap-1.5 text-pretty">
                  <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    {t(problem === 'unreachable' ? 'server.folderUnreachable' : 'server.folderTrouble', { folder })} {t('server.folderCheck')} <AskIt server={server} about="folder" folder={folder} />
                  </span>
                </p>
              )
          )}
          </div>
          <Arrival>
            {going && (
              <div className="flex flex-col gap-1">
                <Progress value={readingPercent(reading)} aria-label={t('server.readingLabel')} className="bg-desk [&>div]:bg-muted-foreground my-1.5 h-1 rounded-full" />
                <TimeLeft waiting={reading.waiting} />
                <p className="text-meta text-pretty">{t('server.readingNoWait')}</p>
              </div>
            )}
          </Arrival>
        </div>
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground absolute top-2.5 right-2.5 max-sm:top-1" onClick={() => setAsking(signedOff ? 'remove' : 'disconnect')} aria-label={t(signedOff ? 'server.removeNamed' : 'server.disconnectNamed', { name })} data-attr="file-server-disconnect" data-testid="file-server-disconnect">
          {t(signedOff ? 'server.remove' : 'server.disconnect')}
        </Button>
      </div>
      <ServerDetails server={server} copied={copied} />
      <DisconnectDialog server={server} open={asking === 'disconnect'} onClose={close} onDone={onDisconnected} />
      <RemoveServerDialog server={server} hasCopiesToDelete={howManyToDelete(copied.data?.toDelete) > 0} open={asking === 'remove'} onClose={close} onDone={onRemoved} />
    </Card>
  )
}

function TimeLeft({ waiting }: { waiting: number }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const first = useRef<ReadingSeen | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    const now = { waiting, at: Date.now() }
    first.current ??= now
    setLeft(minutesLeft(first.current, now))
  }, [waiting])
  if (left === null) return null
  return (
    <p className="text-meta text-muted-foreground tabular-nums" data-testid="file-server-time-left">
      {left < 60 ? t('server.minutesLeft', { count: left }) : t('server.hoursLeft', { count: left / 60 })}
    </p>
  )
}

function Facts({ server: { folders, reading, connectedBy } }: { server: FileServerView }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const stage = readingStage(reading)
  const read = !reading || stage === 'none' ? t('server.readingNone') : t(stage === 'done' ? 'server.readingDone' : 'server.readingOf', { read: count(reading.read), files: count(reading.files) })
  return (
    <p className="text-meta text-muted-foreground tabular-nums" data-testid="file-server-reading">
      {[folders.length === 0 ? t('server.noFolders') : read, connectedBy && t('server.connectedBy', { name: connectedBy })].filter(Boolean).join(CLAUSE_JOIN)}
    </p>
  )
}
