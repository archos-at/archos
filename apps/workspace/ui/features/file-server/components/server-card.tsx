'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { Folder, Server, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView, ReadingProgress, SharedFolder } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatMoment } from '@/lib/format'
import { readingPercent, readingStage } from '../lib/reading'
import { DisconnectDialog } from './disconnect-dialog'

export function ServerCard({ server, onGone }: { server: FileServerView; onGone: () => unknown }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [leaving, setLeaving] = useState(false)
  return (
    <Card data-testid="file-server" data-server-id={server.id}>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2 leading-snug">
          <Server className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">{server.name}</span>
        </CardTitle>
        <CardDescription role="status" data-testid="file-server-state">
          {server.connected ? (
            <span className="text-success font-medium">{t('server.live')}</span>
          ) : (
            <>
              <span className="text-foreground font-medium">{t('server.away', { since: formatMoment(server.lastSeenAt, locale) })}</span> {t('server.awayHint')}
            </>
          )}
        </CardDescription>
        <CardAction>
          <Button type="button" variant="secondary" size="sm" onClick={() => setLeaving(true)} aria-label={t('server.disconnectNamed', { name: server.name })} data-attr="file-server-disconnect" data-testid="file-server-disconnect">
            {t('server.disconnect')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <dl className="flex flex-col gap-4 text-sm">
          <Fact label={t('server.reading')}>
            <Reading reading={server.reading} />
          </Fact>
          <Fact label={t('server.folders')}>
            <SharedFolders folders={server.folders} />
          </Fact>
          <Fact label={t('server.program')}>
            {[t(`server.systems.${server.platform}`), t('server.version', { version: server.version })].join(CLAUSE_JOIN)}
          </Fact>
        </dl>
      </CardContent>
      <DisconnectDialog server={server} open={leaving} onOpenChange={setLeaving} onDone={onGone} />
    </Card>
  )
}

const Fact = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="flex flex-col gap-x-4 gap-y-1 sm:flex-row">
    <dt className="text-muted-foreground w-40 shrink-0">{label}</dt>
    <dd className="min-w-0 flex-1">{children}</dd>
  </div>
)

function Reading({ reading }: { reading: ReadingProgress | null }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const stage = readingStage(reading)
  if (!reading || stage === 'none') return <p className="text-muted-foreground">{t('server.readingNone')}</p>
  return (
    <div className="flex max-w-prose flex-col gap-1.5" data-testid="file-server-reading">
      <p className="tabular-nums">{t(stage === 'done' ? 'server.readingDone' : 'server.readingOf', { read: count(reading.read), files: count(reading.files) })}</p>
      {stage === 'going' && <Progress value={readingPercent(reading)} aria-label={t('server.readingLabel')} className="max-w-xs" />}
      {reading.withoutText > 0 && (
        <p className="text-meta text-muted-foreground text-pretty">{t('server.readingScans', { count: reading.withoutText, formatted: count(reading.withoutText) })}</p>
      )}
    </div>
  )
}

function SharedFolders({ folders }: { folders: readonly SharedFolder[] }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  if (folders.length === 0) return <p className="text-muted-foreground">{t('server.noFolders')}</p>
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
        {folders.map(({ name, problem }) => (
          <li key={name} className="flex min-w-0 items-center gap-1.5">
            <Folder className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            {problem && (
              <Badge variant="secondary" className="gap-1">
                <TriangleAlert className="text-warning size-3" aria-hidden />
                {t(problem === 'unreachable' ? 'server.folderUnreachable' : 'server.folderTrouble')}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground">{t('server.foldersHint')}</p>
    </div>
  )
}
