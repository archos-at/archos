'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { listServerCopies } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { documentFilesHref } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { ServerCopied } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatMomentNamingToday } from '@/lib/format'
import { useLoaded } from '../hooks/use-loaded'
import { SERVER_FILES_LOG } from '../lib/address'

/** Which files left the server for a project, and the way to who opened what. */
export function ServerCopies({ serverId }: { serverId: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const { data, problem, reload } = useLoaded(`copies:${serverId}`, (signal) => listServerCopies(serverId, signal))
  const copies = data?.copies ?? []
  return (
    <div className="text-meta flex flex-col items-start gap-1 py-1" data-testid="file-server-copies">
      {data && copies.length === 0 && <p className="text-pretty">{t('copies.none')}</p>}
      {!data && problem !== null && (
        <p className="text-pretty">
          {t('copies.failed')}{' '}
          <Button type="button" variant="inline" onClick={() => void reload()} data-attr="file-server-copies-again">
            {t('copies.again')}
          </Button>
        </p>
      )}
      {copies.length > 0 && (
        <Collapsible className="flex w-full flex-col">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="inline" className="touch-target group self-start" data-attr="file-server-copies" data-testid="file-server-copies-show">
              {t('copies.some', { count: copies.length, formatted: count(copies.length) })}
              <ChevronDown className="duration-quick size-3.5 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex max-h-80 flex-col gap-2.5 overflow-y-auto py-2">
              {copies.map((copy) => (
                <CopyRow key={copy.documentId} copy={copy} />
              ))}
            </ul>
            <p className="text-muted-foreground pb-1 text-pretty">
              {data?.complete === false && `${t('copies.newest')} `}
              {t('copies.inSight')}
            </p>
          </CollapsibleContent>
        </Collapsible>
      )}
      <Button asChild variant="inline" className="touch-target" data-attr="file-server-log">
        <Link href={SERVER_FILES_LOG} data-testid="file-server-log">
          {t('copies.log')}
        </Link>
      </Button>
    </div>
  )
}

function CopyRow({ copy: { documentId, name, projectId, projectName, path, copiedBy, copiedAt } }: { copy: ServerCopied }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const when = formatMomentNamingToday(copiedAt, locale)
  return (
    <li className="min-w-0" data-testid="file-server-copy">
      <Link href={documentFilesHref(projectId, documentId)} className="font-medium underline-offset-[3px] [overflow-wrap:anywhere] hover:underline" data-attr="file-server-copy-open">
        {name}
      </Link>
      <p className="text-muted-foreground [overflow-wrap:anywhere]">{[projectName, copiedBy ? t('copies.madeBy', { name: copiedBy, when }) : t('copies.madeWhen', { when })].join(CLAUSE_JOIN)}</p>
      <p className="text-muted-foreground [overflow-wrap:anywhere]">{t('copies.from', { path })}</p>
    </li>
  )
}
