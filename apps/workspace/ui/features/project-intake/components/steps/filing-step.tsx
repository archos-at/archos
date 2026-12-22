'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { FolderUp, TriangleAlert, Upload } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { ProjectUppyUpload } from '@/features/documents/components/project-uppy-upload'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { isFolderUpload } from '@/features/documents/lib/folder-upload-plan'
import type { FilingFolderSuggestion } from '@/features/documents/lib/filing-suggestions'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { formatBytes } from '@/lib/format'
import { FilingSection } from '../filing-section'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import { AccessSummary, accessRows } from '../filing/access-panel'
import { filingSetupClient, type FilingSetupClient } from '../filing/filing-client'
import { FilingCard, FilingHead } from '../filing/filing-atoms'
import { FolderChoiceTree } from '../filing/folder-choice-tree'
import { BeforeUpload, FolderDropArea } from '../filing/folder-drop-area'
import { MAX_DROPPED_FILES } from '@/features/documents/lib/dropped-entries'
import { arrivedUploads } from '../../lib/upload-groups'
import { accessFolders, isFolderExcluded } from '../filing/folder-tree'
import { ProjectFoldersCard } from '../filing/project-folders-card'
import { ScreeningSummary } from '../filing/screening-panel'
import { UploadingView, type FilingUploads } from '../filing/uploading-view'
import { useFilingSetup } from '../filing/use-filing-setup'
import type { SetupStepProps } from './types'

export interface FilingStepProps extends SetupStepProps {
  processing?: boolean
  uploadsFailed?: boolean
  uploads?: FilingUploads
  filing?: { entries: readonly FilingFolderSuggestion[]; onSettled: () => void }
  client?: FilingSetupClient
  initialChoice?: readonly File[]
}

type Mode = 'empty' | 'chosen' | 'uploading' | 'arrived' | 'project'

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
  uploads,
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

  const number = (value: number): string => value.toLocaleString(locale)
  const held = setup.preview?.held.length ?? 0
  const sending = choice ? choice.summary.files - held : 0
  const switchedOff = choice ? choice.summary.totalFiles - choice.summary.files : 0
  const truncated = dropInfo?.truncated ?? false
  const arrival = arrivedUploads(uploads?.files ?? [])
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
        <div className="px-5 py-5" data-testid="filing-summary">
          <SectionLabel as="h2">{t('summary.reads')}</SectionLabel>
          <p className="mt-3 flex items-baseline gap-2.5">
            <span className="text-[56px] font-medium leading-none tabular-nums">{number(sending)}</span>
            <span className="text-xl">{t('summary.filesWord', { count: sending })}</span>
          </p>
          {sending === choice.summary.totalFiles ? (
            <p className="text-muted-foreground mt-3 text-sm">{t('summary.allIn', { size: formatBytes(choice.summary.size, locale) })}</p>
          ) : (
            <dl className="mt-3.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-sm">
              <Deduction value={number(choice.summary.totalFiles)}>{t(truncated ? 'summary.takenLimit' : 'summary.taken')}</Deduction>
              {switchedOff > 0 && <Deduction value={`− ${number(switchedOff)}`}>{t('summary.off', { count: choice.excluded.size })}</Deduction>}
              {held > 0 && <Deduction value={`− ${number(held)}`}>{t('summary.sensitive')}</Deduction>}
            </dl>
          )}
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
        <div className="mx-auto w-full max-w-[1040px] space-y-8">
          <FilingHead title={t('head.title')}>{t('head.choose')}</FilingHead>
          {sent && (
            <p className="text-muted-foreground text-sm" role="status" data-testid="filing-sent">
              {t('choose.sent')}
            </p>
          )}
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_308px] lg:gap-10">
            <FolderDropArea
              onFiles={choose}
              onPickFolder={() => pickFolder.current?.()}
              onPickFiles={() => pickFiles.current?.()}
              disabled={uploading}
            />
            <BeforeUpload />
          </div>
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
              shown: number(choice.summary.totalFiles),
            })}{' '}
            <Button type="button" variant="inline" className="text-muted-foreground" data-attr="intake-other-folder" onClick={setup.discard}>
              {t('head.other')}
            </Button>
          </FilingHead>
          {dropInfo && (truncated || dropInfo.unreadable > 0) && (
            <div
              className="border-warning bg-warning-subtle flex flex-wrap items-center gap-x-5 gap-y-3 rounded-surface border px-[18px] py-3.5 text-sm"
              role="status"
              data-testid="filing-incomplete"
            >
              <TriangleAlert className="text-warning size-5 shrink-0" aria-hidden />
              <div className="min-w-48 flex-1">
                <p className="text-warning text-[15px] font-medium">
                  {truncated && choice.summary.totalFiles >= MAX_DROPPED_FILES
                    ? t('incomplete.tooMany', { limit: number(MAX_DROPPED_FILES) })
                    : t('incomplete.title')}
                </p>
                {truncated && <p>{t('incomplete.truncated', { count: choice.summary.totalFiles, shown: number(choice.summary.totalFiles) })}</p>}
                {dropInfo.unreadable > 0 && <p>{tFiles('workspace.dropUnreadable', { count: dropInfo.unreadable })}</p>}
              </div>
              {truncated && (
                <Button type="button" variant="secondary" className="px-3" data-attr="intake-pick-subfolder" onClick={() => pickFolder.current?.()}>
                  {t('incomplete.pickSubfolder')}
                </Button>
              )}
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_312px] lg:gap-6">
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
                blocked={!setup.screening || sending === 0}
                busyLabel={t('actions.uploading')}
                onClick={upload}
              >
                {choice.summary.files === 0 ? t('actions.nothing') : t('actions.upload', { count: sending, shown: number(sending) })}
              </BusyButton>
            }
            aside={skip}
          />
        </div>
      )}

      {(mode === 'uploading' || mode === 'arrived') && (
        <div className="mx-auto w-full max-w-[1040px] space-y-8" data-testid={mode === 'uploading' ? 'filing-uploading' : 'filing-arrived'}>
          <FilingHead title={t(mode === 'uploading' ? 'head.uploadingTitle' : 'head.arrivedTitle')}>
            {t(mode === 'uploading' ? 'head.uploading' : 'head.arrived')}
          </FilingHead>
          {uploads && arrival.total > 0 && <UploadingView {...uploads} />}
          {mode === 'uploading' && (
            <StepFooter
              attention={arrival.failed > 0}
              note={arrival.failed > 0 ? t('uploading.noteFailed', { count: arrival.failed }) : t('uploading.note')}
              primary={
                <BusyButton type="button" className={PRIMARY_ACTION_CLASS} variant="secondary" icon={<Upload aria-hidden />} data-attr="intake-upload" busy busyLabel={t('actions.uploading')}>
                  {t('actions.uploading')}
                </BusyButton>
              }
            />
          )}
        </div>
      )}

      {mode === 'project' && (
        <div className="mx-auto w-full max-w-[1040px] space-y-6">
          <FilingHead title={t('head.inProjectTitle')}>
            {taking ? t('head.inProject', { count: documents }) : t('head.closed')}
          </FilingHead>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_312px] lg:gap-6">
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

function Deduction({ value, children }: { value: string; children: string }): JSX.Element {
  return (
    <>
      <dt className="text-right font-medium tabular-nums">{value}</dt>
      <dd className="text-muted-foreground">{children}</dd>
    </>
  )
}
