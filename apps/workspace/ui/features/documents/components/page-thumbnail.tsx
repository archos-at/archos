'use client'

import { useEffect, useState, type JSX } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { PageOpening } from '@/lib/pages/opening-wire'
import type { FileItem } from '../file-types'
import { knownOpening, onOpeningChanged, readOpening } from '../lib/page-openings'
import { DocumentKindThumbnail } from './document-kind-thumbnail'
import { PageMiniature } from './page-miniature'

type Shown = { state: 'loading' | 'none' | 'failed' } | { state: 'ready'; opening: PageOpening }

const shownFrom = (opening: PageOpening | null, otherwise: 'loading' | 'none'): Shown => (opening ? { state: 'ready', opening } : { state: otherwise })

const versionOf = ({ contentHash, versionCount, versionState }: FileItem): string => [contentHash, versionCount, versionState].join(':')

export function PageThumbnail({ file, visible, footed }: { file: FileItem; visible: boolean; footed: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { id } = file
  const version = versionOf(file)
  const [shown, setShown] = useState<Shown>(() => shownFrom(knownOpening(id), 'loading'))

  useEffect(() => {
    if (!visible) return
    let leaving = new AbortController()
    const read = (): void => {
      leaving.abort()
      const asked = new AbortController()
      leaving = asked
      readOpening(id, asked.signal).then(
        (opening) => {
          if (!asked.signal.aborted) setShown(shownFrom(opening, 'none'))
        },
        () => {
          if (!asked.signal.aborted) setShown((before) => (before.state === 'ready' ? before : { state: 'failed' }))
        }
      )
    }
    read()
    const stop = onOpeningChanged(id, read)
    return () => {
      stop()
      leaving.abort()
    }
  }, [id, version, visible])

  if (shown.state === 'loading') return <Skeleton className="absolute inset-0 h-full w-full rounded-none" data-testid="thumbnail-skeleton" />
  if (shown.state !== 'ready') {
    return <DocumentKindThumbnail kind="page" variant="fill" failed={shown.state === 'failed'} failedLabel={t('thumbnail.unavailable')} />
  }
  const opening: PageOpening = shown.opening.length > 0 ? shown.opening : [{ kind: 'text', runs: [{ text: t('thumbnail.emptyPage') }] }]
  return <PageMiniature opening={opening} icon={file.pageFacts?.icon ?? null} footed={footed} />
}
