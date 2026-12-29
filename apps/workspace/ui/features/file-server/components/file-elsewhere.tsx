'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { FileX } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { documentFilesHref } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatDate } from '@/lib/format'
import { serverHref } from '@/shared/navigation/server-href'
import { useFileElsewhere } from '../hooks/use-file-elsewhere'
import { folderOf, lastStep } from '../lib/address'

/** A link outlives the place it names: says that the file left it, and leads to where one of its name lies now, or to the project's copy. */
export function FileElsewhere({ projectId, path }: { projectId: string; path: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const found = useFileElsewhere(projectId, path)
  const nothing = found !== null && found.named.length === 0 && found.copyId === null
  return (
    <Alert role="status" className="mb-4 max-w-2xl" data-testid="server-file-elsewhere">
      <FileX aria-hidden />
      <AlertTitle className="[overflow-wrap:anywhere]">{t('place.movedTitle', { name: lastStep(path) })}</AlertTitle>
      <AlertDescription>
        <p>{t(found === null ? 'place.movedLooking' : nothing ? 'place.movedNowhere' : 'place.movedFound')}</p>
        {found && !nothing && (
          <div className="mt-2 flex flex-wrap gap-2">
            {found.named.map((entry) => (
              <Button key={entry.path} asChild size="sm" variant="secondary" className="max-w-full" data-attr="server-file-elsewhere-open">
                <Link href={serverHref(projectId, entry.path)} title={entry.path}>
                  <span className="truncate">{t('place.movedOpen', { folder: lastStep(folderOf(entry.path)), modified: entry.modified ? formatDate(entry.modified, locale) : '' })}</span>
                </Link>
              </Button>
            ))}
            {found.copyId && (
              <Button asChild size="sm" variant="secondary" data-attr="server-file-elsewhere-copy">
                <Link href={documentFilesHref(projectId, found.copyId)}>{t('place.movedCopy')}</Link>
              </Button>
            )}
          </div>
        )}
      </AlertDescription>
    </Alert>
  )
}
