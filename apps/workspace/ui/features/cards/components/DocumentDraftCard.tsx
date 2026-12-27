'use client'

import { useState, type FC, type MouseEvent } from 'react'
import { AnimatePresence, motion, motionInstant, motionQuick, motionSnapExit } from '@/components/motion'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { StackedLabel } from '@/components/ui/stacked-label'
import { AuthorshipLine } from '@/features/documents/chat-card-parts'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import { cn } from '@/lib/utils'
import { useDraftFiling } from '../hooks/use-draft-filing'
import { CARD_SHELL } from './card-chrome'
import { ClampedText } from './ClampedText'
import { DocumentDraftPreviewDialog } from './DocumentDraftPreviewDialog'
import {
  DRAFT_ACTION,
  DraftConflictNotice,
  DraftMenu,
  DraftSaveDialog,
  ProjectChangeNotice,
  openFiled,
  openFiledInPlace,
} from './draft-filing-parts'
import { ConfidentialReleaseNotice } from './confidential-release-notice'
import { useDraftLife } from '../hooks/use-draft-life'

interface DocumentDraftCardProps {
  title: string
  path: string
  bytes: number
  version: number
  documentId?: string | null
  versionId?: string | null
  versionState?: DocumentVersionState | null
  filedDraftVersion?: number | null
  removed?: boolean | null
  messageId?: string
  cardKey: string
  decisionsMustPersist?: boolean
}

const CARD_CONTROLS = 'a, button, input, textarea'

export const DocumentDraftCard: FC<DocumentDraftCardProps> = (props) => {
  const { title, path, bytes, version } = props
  const t = useTranslations(chatCopy)
  const isMobile = useIsMobile()
  const reduced = useReducedMotion()
  const filing = useDraftFiling(props)
  const life = useDraftLife(props)
  const { conversationId, projectId, shownFiled, shownDocumentId, href, isFiling } = filing
  const openLabel = filing.personal ? t('cards.documentDraft.personal.open') : t('cards.documentDraft.open')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)

  const openFromCard = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return
    if (event.target.closest(CARD_CONTROLS)) return
    if (window.getSelection()?.toString()) return
    if (shownFiled && href && shownDocumentId && projectId) {
      openFiled({ documentId: shownDocumentId, projectId, href, isMobile })
    } else if (shownFiled && href) {
      window.location.assign(href)
    } else if (!filing.filedKnown && conversationId) {
      setPreviewOpen(true)
    }
  }

  if (life.removed) {
    return (
      <Card data-testid="document-draft-card" data-removed="true" className={cn(CARD_SHELL, 'gap-1 p-5')}>
        <SectionLabel>{t('cards.fileDraft.removed')}</SectionLabel>
        <ClampedText className="card-title text-muted-foreground">{title}</ClampedText>
        <p className="card-caption text-muted-foreground">
          {t('cards.fileDraft.removedNote')}
          {shownFiled && ` ${t('cards.fileDraft.removedFiled')}`}
        </p>
        {shownFiled && href && shownDocumentId && (
          <a href={href} className={DRAFT_ACTION} data-testid="document-draft-open">
            {openLabel}
          </a>
        )}
      </Card>
    )
  }

  const head = (
    <>
      <DraftMenu life={life} name={title} filed={shownFiled} onRemoved={() => {}} className="absolute right-2 top-2" />
      <SectionLabel>{t('cards.documentDraft.eyebrow')}</SectionLabel>

      <div className="flex min-w-0 flex-col">
        <ClampedText className="card-title text-foreground">{title}</ClampedText>
        <ClampedText className="card-caption font-mono text-muted-foreground">{path}</ClampedText>
        <AuthorshipLine authoredBy="agent" className="mt-0.5" />
      </div>
    </>
  )

  if (life.superseded) {
    return (
      <Card data-testid="document-draft-card" className={cn(CARD_SHELL, 'relative gap-2 p-5')}>
        {head}
        <p className="card-caption text-muted-foreground" data-testid="document-draft-superseded">
          {t('cards.fileDraft.superseded')}
        </p>
      </Card>
    )
  }

  return (
    <Card data-testid="document-draft-card" onClick={openFromCard} className={cn(CARD_SHELL, 'relative cursor-pointer gap-2 p-5')}>
      {head}

      <p className="card-caption flex flex-wrap items-center gap-x-3 text-muted-foreground">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={filing.stateLabel}
            data-testid="document-draft-state"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: reduced ? motionInstant : motionQuick }}
            exit={{ opacity: 0, transition: reduced ? motionInstant : motionSnapExit }}
          >
            {filing.stateLabel}
          </motion.span>
        </AnimatePresence>

        {!filing.filedKnown && conversationId && (
          <button type="button" className={DRAFT_ACTION} onClick={() => setPreviewOpen(true)}>
            {t('cards.documentDraft.preview')}
          </button>
        )}

        {filing.canFile && (
          <button
            type="button"
            className={DRAFT_ACTION}
            aria-disabled={isFiling || undefined}
            aria-busy={isFiling || undefined}
            onClick={() => setSaveOpen(true)}
            data-testid="document-draft-file"
          >
            <StackedLabel
              busy={isFiling}
              idle={filing.personal ? t('cards.documentDraft.personal.file') : t('cards.documentDraft.file')}
              working={t('cards.documentDraft.filing')} />
          </button>
        )}

        {shownFiled && href && shownDocumentId && (
          <a
            href={href}
            className={DRAFT_ACTION}
            data-testid="document-draft-open"
            onClick={(event) =>
              projectId && openFiledInPlace(event, { documentId: shownDocumentId, projectId, href, isMobile })
            }
          >
            {openLabel}
          </a>
        )}

        {filing.canUpdate && (
          <button
            type="button"
            className={DRAFT_ACTION}
            aria-disabled={isFiling || undefined}
            aria-busy={isFiling || undefined}
            onClick={() => void filing.update()}
            data-testid="document-draft-update"
          >
            <StackedLabel
              busy={isFiling}
              idle={filing.personal ? t('cards.documentDraft.personal.update') : t('cards.fileDraft.updateInProject')}
              working={t('cards.fileDraft.updating')}
            />
          </button>
        )}
      </p>

      {filing.error && !saveOpen && (
        <p className="card-caption text-destructive" data-testid="document-draft-error">
          {filing.error}
        </p>
      )}

      <DraftConflictNotice filing={filing} />
      <ConfidentialReleaseNotice filing={filing} />
      <ProjectChangeNotice filing={filing} name={title} onFileAsOwn={() => setSaveOpen(true)} />

      {(filing.canFile || filing.projectChange) && (
        <DraftSaveDialog
          filing={filing}
          open={saveOpen}
          onOpenChange={setSaveOpen}
          title={title}
          path={path}
          asOwn={Boolean(filing.projectChange)}
        />
      )}

      {!shownFiled && conversationId && (
        <DocumentDraftPreviewDialog
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title={title}
          path={path}
          version={version}
          bytes={bytes}
          conversationId={conversationId}
        />
      )}
    </Card>
  )
}
