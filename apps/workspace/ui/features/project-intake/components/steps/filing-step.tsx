'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { FolderUp, TriangleAlert, Upload } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ProjectUppyUpload } from '@/features/documents/components/project-uppy-upload'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { isFolderUpload } from '@/features/documents/lib/folder-upload-plan'
import type { FilingFolderSuggestion } from '@/features/documents/lib/filing-suggestions'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { formatBytes } from '@/lib/format'
import { FilingSection } from '../filing-section'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import { AccessSummary, accessRows } from '../filing/access-panel'
import type { ExclusionReason } from '../filing/default-exclusions'
import { filingSetupClient, type FilingSetupClient } from '../filing/filing-client'
import { FilingCard, FilingHead } from '../filing/filing-atoms'
import { FolderChoiceTree } from '../filing/folder-choice-tree'
import { FolderDropArea } from '../filing/folder-drop-area'
import { accessFolders, isFolderExcluded } from '../filing/folder-tree'
import { ProjectFoldersCard } from '../filing/project-folders-card'
import { ScreeningSummary } from '../filing/screening-panel'
import { useFilingSetup, type FilingChoice } from '../filing/use-filing-setup'
import type { SetupStepProps } from './types'

export interface FilingStepProps extends SetupStepProps {
  processing?: boolean
  uploadsFailed?: boolean
  filing?: { entries: readonly FilingFolderSuggestion[]; onSettled: () => void }
  client?: FilingSetupClient
  initialChoice?: readonly File[]
}

type Mode = 'empty' | 'chosen' | 'uploading' | 'arrived' | 'project'

function leftOut(choice: FilingChoice, t: Translator, locale: string): string {
  const size = formatBytes(choice.summary.size, locale)
  if (choice.excluded.size === 0) return t('summary.allIn', { size })
  const reasons = [...choice.excluded].map((path) => choice.proposed.get(path))
  if (reasons.some((reason) => reason === undefined)) {
    return t('summary.left', { size, what: t('summary.leftFolders', { count: choice.excluded.size }) })
  }
  const kinds = [...new Set(reasons as ExclusionReason[])].map((reason) => t(`summary.reasons.${reason}`))
  const what = new Intl.ListFormat(locale, { type: 'conjunction' }).format(kinds)
  return t('summary.left', { size, what })
}

export function FilingStep({
  view,
  projectId,
  canUpload,
  uploading,
  processing = false,
  onFiles,
  onNext,
  onGoTo,
  filing,
  client = filingSetupClient,
  initialChoice,
  uploadsFailed = false,
}: FilingStepProps): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const tFiles = useTranslations(filesCopy)
  const { locale } = useLocale()
  const setup = useFilingSetup({ projectId, client, initialChoice })
  const [sent, setSent] = useState(false)
  const [dropInfo, setDropInfo] = useState<DropInfo | null>(null)
  const pickFolder = useRef<(() => void) | null>(null)
  const pickFiles = useRef<(() => void) | null>(null)
  const finished = view.status === 'completed'
  const documents = view.counts.documentsRead + view.counts.unreadDocuments
  const taking = canUpload && !finished
  const { choice } = setup
  const underway = view.status === 'reading' || (view.status === 'waiting' && documents > 0)
  const wasUnderway = useRef(underway)
  useEffect(() => {
    const started = !wasUnderway.current && underway
    wasUnderway.current = underway
    if (started && !choice && !uploadsFailed) onGoTo('reading')
  }, [choice, onGoTo, underway, uploadsFailed])
  const withoutChoice = (): Mode => {
    if (uploading) return 'uploading'
    if (processing && taking) return 'arrived'
    return documents > 0 || !taking ? 'project' : 'empty'
  }
  const mode: Mode = choice ? 'chosen' : withoutChoice()

  const choose = (files: File[], info?: DropInfo): void => {
    setSent(false)
    if (!isFolderUpload(files)) {
      onFiles(files, info)
      return
    }
    setDropInfo(info ?? null)
    setup.choose(files)
  }

  const upload = (): void => {
    const files = setup.filesToSend()
    if (files.length === 0) return
    onFiles(files)
    setup.discard()
    setSent(true)
  }

  const canManage = setup.screening?.canManage ?? false
  const chosenTop = choice ? accessFolders(choice.tree).filter((node) => !isFolderExcluded(choice.excluded, node.path)) : []
  const rows = accessRows(setup.folders, chosenTop)
  const skip = onNext && (
    <button data-attr="intake-next" type="button" className={ASIDE_ACTION_CLASS} onClick={documents === 0 ? () => onGoTo('questions') : onNext}>
      {t('actions.skip')}
    </button>
  )

  const summary = (
    <FilingCard aria-label={t('summary.label')} data-testid="filing-summary-card">
      {choice && (
        <div className="px-[18px] py-4">
          <p className="text-muted-foreground text-xs">{t('summary.reads')}</p>
          <p className="mt-0.5 text-[28px] font-medium leading-tight tabular-nums">
            {t('summary.files', { count: choice.summary.files })}
          </p>
          <p className="text-muted-foreground mt-0.5 text-xs" data-testid="filing-summary">
            {leftOut(choice, t, locale)}
          </p>
        </div>
      )}
      {(taking || choice) && (
        <ScreeningSummary
          screening={setup.screening}
          loadFailed={setup.screeningFailed}
          onRetry={setup.retryScreening}
          preview={setup.preview}
          draft={setup.draft}
          onDraftChange={setup.setDraft}
          onSave={setup.saveScreening}
        />
      )}
      <AccessSummary
        projectId={projectId}
        rows={rows}
        canManage={canManage && !finished}
        loadFailed={setup.foldersFailed}
        ensureFolder={(path) => client.ensureFolder(projectId, path)}
        onChanged={setup.reloadFolders}
      />
    </FilingCard>
  )

  return (
    <div className="pb-4" data-testid="setup-step-filing">
      {/* The project's own pickers, without a trigger of their own: the drop
          area, the footer and the folder card open them. */}
      <div hidden>
        <ProjectUppyUpload
          projectId={projectId}
          onUpload={(files) => choose(files)}
          isUploading={uploading}
          allowFolders
          pickFolderRef={pickFolder}
          pickFilesRef={pickFiles}
        />
      </div>

      {mode === 'empty' && (
        <div className="mx-auto w-full max-w-[640px] space-y-6">
          <FilingHead title={t('head.title')}>{t('head.choose')}</FilingHead>
          {sent && (
            <p className="text-muted-foreground text-sm" role="status" data-testid="filing-sent">
              {t('choose.sent')}
            </p>
          )}
          <FolderDropArea
            onFiles={choose}
            onPickFolder={() => pickFolder.current?.()}
            onPickFiles={() => pickFiles.current?.()}
            disabled={uploading}
          />
          <StepFooter
            primary={
              <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={() => pickFolder.current?.()} data-attr="intake-pick-folder">
                <FolderUp aria-hidden />
                {t('choose.pickFolder')}
              </Button>
            }
            aside={skip}
          />
        </div>
      )}

      {mode === 'chosen' && choice && (
        <div className="mx-auto w-full max-w-[1040px] space-y-6">
          <FilingHead title={t('head.title')}>
            {t('head.chosen', {
              name: choice.tree.root.children.length === 1 ? (choice.tree.root.children[0]?.name ?? '') : t('tree.allChosen'),
              count: choice.summary.totalFiles,
            })}{' '}
            <Button type="button" variant="inline" className="text-muted-foreground" onClick={setup.discard}>
              {t('head.other')}
            </Button>
          </FilingHead>
          {dropInfo && (dropInfo.truncated || dropInfo.unreadable > 0) && (
            <div className="text-warning flex items-start gap-2 text-[13px]" role="status" data-testid="filing-incomplete">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="space-y-1">
                {dropInfo.truncated && <p>{tFiles('workspace.dropTruncated', { count: choice.summary.totalFiles })}</p>}
                {dropInfo.unreadable > 0 && <p>{tFiles('workspace.dropUnreadable', { count: dropInfo.unreadable })}</p>}
              </div>
            </div>
          )}
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_320px] md:gap-6">
            <FolderChoiceTree
              tree={choice.tree}
              excluded={choice.excluded}
              proposed={choice.proposed}
              heldIn={setup.preview?.heldIn ?? new Map()}
              summary={choice.summary}
              onToggle={setup.toggle}
            />
            {summary}
          </div>
          <StepFooter
            primary={
              <BusyButton
                type="button"
                className={PRIMARY_ACTION_CLASS}
                icon={<Upload aria-hidden />}
                busy={uploading}
                blocked={!setup.screening || choice.summary.files === 0}
                busyLabel={t('actions.uploading')}
                onClick={upload}
              >
                {choice.summary.files === 0 ? t('actions.nothing') : t('actions.upload', { count: choice.summary.files })}
              </BusyButton>
            }
            aside={skip}
          />
        </div>
      )}

      {mode === 'uploading' && (
        <div className="mx-auto w-full max-w-[640px] space-y-6" data-testid="filing-uploading">
          <FilingHead title={t('head.uploadingTitle')}>{t('head.uploading')}</FilingHead>
          <StepFooter
            primary={
              <BusyButton type="button" className={PRIMARY_ACTION_CLASS} busy busyLabel={t('actions.uploading')}>
                {t('actions.uploading')}
              </BusyButton>
            }
          />
        </div>
      )}

      {mode === 'arrived' && (
        <div className="mx-auto w-full max-w-[640px]" data-testid="filing-arrived">
          <FilingHead title={t('head.arrivedTitle')}>{t('head.arrived')}</FilingHead>
        </div>
      )}

      {mode === 'project' && (
        <div className="mx-auto w-full max-w-[1040px] space-y-6">
          <FilingHead title={t('head.inProjectTitle')}>
            {taking ? t('head.inProject', { count: documents }) : t('head.closed')}
          </FilingHead>
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_320px] md:gap-6">
            <ProjectFoldersCard
              rows={rows}
              documents={documents}
              onAddMore={taking ? () => pickFolder.current?.() : undefined}
              onFiles={choose}
            />
            {summary}
          </div>
          {filing && !finished && <FilingSection entries={filing.entries} onSettled={filing.onSettled} />}
        </div>
      )}
    </div>
  )
}
