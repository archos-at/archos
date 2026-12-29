'use client'

import type { JSX } from 'react'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { FileText, X } from 'lucide-react'
import { AnimatePresence, motion, motionEntrance } from '@/components/motion'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentTitle } from '@/lib/documents/display-name'
import { sourceBase, sourceTint } from '@/lib/ui/source-tint'
import { cn } from '@/lib/utils'
import type { ComposerSubject } from '@/features/chat/types'
import { DOCUMENT_VERSION_STATES, type DocumentVersionState } from '@/lib/documents/lifecycle-types'
import { documentFilesHref } from '../lib/document-question'

const SUBJECT_SHELVES = ['project', 'office_shelf', 'personal', 'session'] as const

interface DocumentSubjectStatus {
  filename?: string
  displayName?: string | null
  modelCopy?: { name: string } | null
  scope?: string | null
  openVersion?: { id?: string | null; state?: string | null } | null
}

export interface ResolvedSubjectIdentity {
  title: string | null
  filename: string | null
  shelf?: ComposerSubject['shelf']
  versionId?: string | null
  versionState?: DocumentVersionState | null
}

export function ComposerSubjectBar({
  subject,
  projectId,
  onClear,
  onResolved,
  onShowFile,
}: {
  subject: ComposerSubject | null
  projectId: string | null
  onClear: () => void
  onResolved: (identity: ResolvedSubjectIdentity) => void
  onShowFile?: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)

  const onResolvedRef = useRef(onResolved)
  useEffect(() => {
    onResolvedRef.current = onResolved
  }, [onResolved])

  const attemptedRef = useRef<string | null>(null)
  const resourceId = subject?.resourceId ?? null

  useEffect(() => {
    if (!resourceId) return
    if (attemptedRef.current === resourceId) return
    attemptedRef.current = resourceId
    let cancelled = false
    fetch(`/api/documents/${encodeURIComponent(resourceId)}/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: DocumentSubjectStatus | null) => {
        if (cancelled || !body) return
        const filename = body.filename?.trim() || null
        const title = filename && documentTitle({ ...body, filename })
        const shelf = SUBJECT_SHELVES.find((value) => value === body.scope)
        const open = body.openVersion ?? null
        const versionState = DOCUMENT_VERSION_STATES.find((value) => value === open?.state) ?? null
        onResolvedRef.current({
          title,
          filename,
          shelf,
          versionId: open?.id ?? null,
          versionState,
        })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [resourceId])

  const name = subject?.title?.trim() || t('assignment.thisFile')
  const href =
    subject && projectId && subject.shelf === 'project'
      ? documentFilesHref(projectId, subject.resourceId)
      : null
  const hint = t('assignment.subjectHint')

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {subject && (
        <motion.div
          key={subject.resourceId}
          data-testid="composer-subject-bar"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={motionEntrance}
          className="mb-2 flex min-h-8 min-w-0 items-center gap-1.5 rounded-control border py-0.5 pr-0.5 pl-2.5 text-xs leading-snug whitespace-nowrap"
          style={sourceTint('project')}
        >
          <FileText className="size-3.5 shrink-0" style={{ color: sourceBase('project') }} aria-hidden />
          <span className="text-muted-foreground shrink-0" title={hint}>
            {t('assignment.about')}
          </span>
          {href ? (
            <Link href={href} className="flex min-w-0 font-medium underline-offset-2 hover:underline">
              <MiddleTruncate text={name} />
            </Link>
          ) : (
            <MiddleTruncate text={name} className="font-medium" />
          )}
          <span className="sr-only">{hint}</span>
          {onShowFile && (
            <button data-attr="composer-show-file"
              type="button"
              data-testid="composer-show-file"
              onClick={onShowFile}
              className="text-muted-foreground hover:text-foreground pointer-coarse:min-h-11 ml-auto shrink-0 rounded-control px-1.5 py-1 text-xs"
            >
              {t('assignment.showFile')}
            </button>
          )}
          <button data-attr="files-clear"
            type="button"
            onClick={onClear}
            aria-label={t('assignment.subjectClear')}
            className={cn(
              'focus-visible:ring-ring/60 text-muted-foreground hover:text-foreground duration-quick pointer-coarse:inline-flex pointer-coarse:size-11 pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:p-0 shrink-0 rounded-control p-1.5 transition-colors ease-out focus-visible:ring-2',
              !onShowFile && 'ml-auto'
            )}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
