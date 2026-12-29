'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Check, FolderInput } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { DOCUMENT_HEADER_WORD } from '@/components/ui/document-frame'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'
import type { Standing } from '../lib/keeping'

/** Files what is shown into the project, or leads to the copy it has. */
export function StandingAction({ projectId, name, standing: { inProject, running, keep } }: { projectId: string; name: string; standing: Standing }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  if (keep) {
    return (
      <BusyButton
        type="button"
        variant={inProject ? 'default' : 'secondary'}
        size="sm"
        className={cn(DOCUMENT_HEADER_WORD, '@max-md:[&>span]:sr-only')}
        icon={<FolderInput aria-hidden />}
        busy={running}
        busyLabel={t('place.keeping')}
        onClick={keep}
        aria-label={t(inProject ? 'place.keepNewer' : 'place.keepNamed', { name })}
        title={t(inProject ? 'place.keepNewer' : 'place.keepNamed', { name })}
        data-attr="server-viewer-keep"
        data-testid="server-viewer-keep"
      >
        {t(inProject ? 'place.newer' : 'place.keep')}
      </BusyButton>
    )
  }
  if (!inProject) return null
  return (
    <Button asChild variant="secondary" size="sm" className={DOCUMENT_HEADER_WORD} data-attr="server-viewer-in-project">
      <Link href={documentFilesHref(projectId, inProject.document_id)} aria-label={t('place.openInProject', { name })} data-testid="server-viewer-in-project">
        {!inProject.newer && !inProject.differs && <Check className="text-success" aria-hidden />}
        <span className="@max-md:sr-only">{t(inProject.newer ? 'place.older' : 'place.inProject')}</span>
      </Link>
    </Button>
  )
}
