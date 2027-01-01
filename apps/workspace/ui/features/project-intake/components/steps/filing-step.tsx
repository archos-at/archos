'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, FolderUp, Upload } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ProjectUppyUpload } from '@/features/documents/components/project-uppy-upload'
import { isFolderUpload } from '@/features/documents/lib/folder-upload-plan'
import type { FilingFolderSuggestion } from '@/features/documents/lib/filing-suggestions'
import { uploadRefusal } from '@/features/documents/validation'
import { useTranslations } from '@/i18n'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { useAppConfig } from '@/shared/context'
import { cn } from '@/lib/utils'
import { useArrivesOnChange } from '../../hooks/use-arrives-on-change'
import type { Arrival } from '../../lib/arrived-files'
import { FilingSection } from '../filing-section'
import { ASIDE_ACTION_CLASS, PRIMARY_ACTION_CLASS, StepFooter } from '../setup-frame'
import { AccessSummary, accessRows } from '../filing/access-panel'
import { ChoiceCard, UnreadNote } from '../filing/choice-card'
import { choiceOutcome } from '../filing/choice-outcome'
import { filingSetupClient, type FilingSetupClient } from '../filing/filing-client'
import { FilingCard, FilingHead } from '../filing/filing-atoms'
import { FolderChoiceTree } from '../filing/folder-choice-tree'
import { FolderDropArea } from '../filing/folder-drop-area'
import { accessFolders, isFolderExcluded } from '../filing/folder-tree'
import { MailReleaseQuestion } from '../filing/mail-release-question'
import { ProjectFoldersCard } from '../filing/project-folders-card'
import { ScreeningSummary } from '../filing/screening-panel'
import { ProgressCount } from '../progress-count'
import { useFilingSetup } from '../filing/use-filing-setup'
import type { SetupStepProps } from './types'

export interface FilingStepProps extends SetupStepProps {
  processing?: boolean
  uploadsFailed?: boolean
  filing?: { entries: readonly FilingFolderSuggestion[]; onSettled: () => void }
  client?: FilingSetupClient
  initialChoice?: readonly File[]
  /** A folder dropped before this step was open. */
  folder?: File[] | null
  onFolderTaken?: () => void
  tray?: ReactNode
  arrival?: Arrival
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
  folder = null,
  onFolderTaken,
  tray,
  arrival,
  onLeave,
}: FilingStepProps): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const { fileUpload } = useAppConfig()
  const refusalOf = useCallback((file: File) => uploadRefusal(file, fileUpload, { projectFolder: true }), [fileUpload])
  const [adjusting, setAdjusting] = useState(false)
  const [mailsReleased, setMailsReleased] = useState(false)
  const setup = useFilingSetup({ projectId, client, initialChoice })
  const sending = useRef(false)
  const pickFolder = useRef<(() => void) | null>(null)
  const pickFiles = useRef<(() => void) | null>(null)
  const finished = view.status === 'completed'
  const readable = view.counts.documentsRead + view.counts.unreadDocuments
  const documents = readable + (view.counts.filedUnread ?? 0)
  const taking = canUpload && !finished
  const { choice, preview } = setup
  const outcome = useMemo(
    () => (choice ? choiceOutcome(choice.tree, choice.excluded, preview, refusalOf) : null),
    [choice, preview, refusalOf]
  )
  const underway = view.status === 'reading' || (view.status === 'waiting' && readable > 0)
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
  const arrives = useArrivesOnChange(mode)
  const adjustArrives = useArrivesOnChange(String(adjusting))
  const { discard } = setup
  // The upload may still be asked about and cancelled, so the choice stays until it runs.
  useEffect(() => {
    if (!uploading || !sending.current) return
    sending.current = false
    discard()
  }, [uploading, discard])

  const choose = (files: File[]): void => {
    sending.current = false
    if (!isFolderUpload(files)) {
      onFiles(files)
      return
    }
    setAdjusting(false)
    setMailsReleased(false)
    setup.choose(files)
  }

  const { choose: chooseFolder } = setup
  useEffect(() => {
    if (!folder) return
    setMailsReleased(false)
    chooseFolder(folder)
    onFolderTaken?.()
  }, [chooseFolder, folder, onFolderTaken])

  const upload = (): void => {
    const files = setup.filesToSend()
    if (files.length === 0) return
    sending.current = true
    if (mailsReleased) onFiles(files, { truncated: false, unreadable: 0, mailsReleased })
    else onFiles(files)
  }

  const canManage = setup.screening?.canManage ?? false
  const chosenTop = choice ? accessFolders(choice.tree).filter((node) => !isFolderExcluded(choice.excluded, node.path)) : []
  const rows = accessRows(setup.folders, chosenTop)
  const skip = onNext && (
    <button data-attr="intake-next" type="button" className={ASIDE_ACTION_CLASS} onClick={readable === 0 ? () => onGoTo('questions') : onNext}>
      {t('actions.skip')}
    </button>
  )

  const screeningSummary = (
    <ScreeningSummary
      screening={setup.screening}
      loadFailed={setup.screeningFailed}
      onRetry={setup.retryScreening}
      preview={setup.preview}
      draft={setup.draft}
      onDraftChange={setup.setDraft}
      onSave={setup.saveScreening}
    />
  )
  const screeningCard = <FilingCard>{screeningSummary}</FilingCard>
  const summary = (
    <FilingCard aria-label={t('summary.label')} data-testid="filing-summary-card">
      {(taking || choice) && screeningSummary}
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
          onUpload={choose}
          isUploading={uploading}
          allowFolders
          projectFolder
          pickFolderRef={pickFolder}
          pickFilesRef={pickFiles}
        />
      </div>

      {mode === 'empty' && (
        <div className={cn('space-y-6', arrives)}>
          <FilingHead title={t('head.title')}>{t('head.choose')}</FilingHead>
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

      {mode === 'chosen' && choice && outcome && (
        <div className={cn('space-y-6', arrives)}>
          <FilingHead title={t('head.readyTitle')}>{t('head.ready')}</FilingHead>
          {adjusting ? (
            <div className="animate-arrive space-y-4 motion-reduce:animate-none" data-testid="filing-adjust">
              <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[12px] px-5 py-3 text-sm" role="status">
                <span data-testid="filing-summary">
                  {t(outcome.staying === 0 ? 'choice.lineAll' : 'choice.line', { count: outcome.uploading, staying: outcome.staying })}
                </span>
                <Button type="button" variant="inline" className="touch-target" onClick={() => setAdjusting(false)} data-attr="intake-adjust-close">
                  {t('choice.close')}
                </Button>
              </div>
              <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_280px] md:gap-6">
                <FolderChoiceTree
                  tree={choice.tree}
                  excluded={choice.excluded}
                  proposed={choice.proposed}
                  heldIn={preview?.heldIn ?? new Map()}
                  summary={choice.summary}
                  onToggle={setup.toggle}
                />
                {summary}
              </div>
            </div>
          ) : (
            <div className={cn('space-y-6', adjustArrives)}>
              <ChoiceCard choice={choice} outcome={outcome} onAdjust={() => setAdjusting(true)} onOther={setup.discard} />
              {(setup.screeningFailed || setup.screening?.office.enabled === false) && screeningCard}
            </div>
          )}
          <MailReleaseQuestion count={outcome.unread.mails} released={mailsReleased} onChange={setMailsReleased} />
          <UnreadNote outcome={outcome} />
          <StepFooter
            primary={
              <BusyButton
                type="button"
                className={PRIMARY_ACTION_CLASS}
                icon={<Upload aria-hidden />}
                busy={uploading}
                blocked={!setup.screening || outcome.uploading === 0}
                busyLabel={t('actions.uploading')}
                onClick={upload}
                data-attr="intake-upload"
              >
                {outcome.uploading === 0 ? t('actions.nothing') : t('actions.upload', { count: outcome.uploading })}
              </BusyButton>
            }
            aside={skip}
          />
        </div>
      )}

      {mode === 'uploading' && (
        <div className={cn('space-y-6', arrives)} data-testid="filing-uploading">
          <FilingHead title={t('head.uploadingTitle')}>{t('head.uploading')}</FilingHead>
          <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-8">
            <div className="space-y-6">
              {arrival && arrival.total > 0 && (
                <ProgressCount
                  eyebrow={t('arrival.eyebrow')}
                  done={arrival.arrived}
                  total={arrival.total}
                  of={t('arrival.of', { total: arrival.total })}
                  label={t('arrival.label', { arrived: arrival.arrived, total: arrival.total })}
                />
              )}
              <div className="border-border bg-card rounded-[12px] border px-[18px] py-4">
                <p className="text-sm font-medium">{t('arrival.noWait')}</p>
                <p className="text-muted-foreground mt-1 text-pretty text-[13px]">{t('arrival.noWaitBody')}</p>
              </div>
            </div>
            {tray}
          </div>
          <StepFooter
            note={t('arrival.stay')}
            primary={
              onLeave ? (
                <Button type="button" className={PRIMARY_ACTION_CLASS} onClick={onLeave} data-attr="intake-background">
                  {t('actions.background')}
                  <ArrowRight aria-hidden />
                </Button>
              ) : (
                <BusyButton type="button" className={PRIMARY_ACTION_CLASS} busy busyLabel={t('actions.uploading')}>
                  {t('actions.uploading')}
                </BusyButton>
              )
            }
          />
        </div>
      )}

      {mode === 'arrived' && (
        <div className={arrives} data-testid="filing-arrived">
          <FilingHead title={t('head.arrivedTitle')}>{t('head.arrived')}</FilingHead>
        </div>
      )}

      {mode === 'project' && (
        <div className={cn('space-y-6', arrives)}>
          <FilingHead title={t('head.inProjectTitle')}>
            {taking ? t('head.inProject', { count: documents }) : t('head.closed')}
          </FilingHead>
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_280px] md:gap-6">
            <ProjectFoldersCard
              rows={rows}
              documents={documents}
              loading={setup.foldersLoading}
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
