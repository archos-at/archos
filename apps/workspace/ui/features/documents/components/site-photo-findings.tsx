'use client'

import { useEffect, useState, type JSX } from 'react'
import { Camera } from 'lucide-react'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { readSitePhotoCheck } from '@/lib/annotations/client'
import type { SitePhotoMark } from '@/lib/annotations/site-photo-wire'
import { reviewFilesHref } from '../lib/open-review'

export interface SitePhotoFindingsProps {
  photoId: string
  projectId: string
  className?: string
}

export function SitePhotoFindings({ photoId, projectId, className }: SitePhotoFindingsProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [fixed, setFixed] = useState<readonly SitePhotoMark[]>([])

  useEffect(() => {
    let live = true
    readSitePhotoCheck(photoId).then(
      (result) => live && setFixed(result.marks.filter((mark) => mark.verdict === 'fixed')),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [photoId])

  if (fixed.length === 0) return null
  const open = fixed.filter((mark) => mark.open).length
  return (
    <InspectorSection label={t('sitePhoto.heading')} icon={Camera} className={className} data-testid="site-photo-findings">
      <InspectorGroup className="space-y-2 p-3">
        <p className="text-foreground text-xs font-medium" data-testid="site-photo-findings-line">
          {open > 0 ? t('sitePhoto.showsFixed', { count: open }) : t('sitePhoto.showsFixedClosed', { count: fixed.length })}
        </p>
        <ol className="space-y-1.5">
          {fixed.map((mark) => (
            <li key={mark.annotationId} className="min-w-0 text-sm" data-testid="site-photo-finding" data-open={mark.open}>
              <a
                href={reviewFilesHref(projectId, { documentId: mark.documentId, annotationId: mark.annotationId })}
                className="text-foreground line-clamp-2 leading-5 hover:underline"
                data-attr="site-photo-finding-open"
              >
                {mark.body}
              </a>
              <span className="text-muted-foreground block truncate text-xs">
                {t('sitePhoto.where', { name: mark.documentName, number: mark.number })}
                {!mark.open && ` · ${t('sitePhoto.closed')}`}
              </span>
            </li>
          ))}
        </ol>
      </InspectorGroup>
    </InspectorSection>
  )
}
