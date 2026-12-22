import type { JSX } from 'react'
import { useMemo } from 'react'
import { History } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FolderUploadPlan } from '../../lib/folder-upload-plan'
import {
  groupByFolder,
  groupRevisionProposals,
  masterTarget,
  type ProposedFile,
  type RevisionChange,
  type RevisionProposals,
} from '../../lib/revision-proposals'
import {
  DecisionBar,
  DecisionFileName,
  DecisionGroupLabel,
  DecisionNote,
  DecisionRow,
  DecisionRowExtra,
  DecisionSection,
  DecisionSubgroup,
  DecisionTarget,
} from '../upload-decision-atoms'
import { CandidatePick, ProposalBox } from './revision-controls'

type Translate = ReturnType<typeof useTranslations>

export function RevisionSection({
  plan,
  pending,
  destination,
  onRevisionChange,
}: {
  plan: FolderUploadPlan
  pending: boolean
  destination: string
  onRevisionChange?: (change: RevisionChange) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const proposals = useMemo(() => groupRevisionProposals(plan.files), [plan.files])
  const { detected, unclear } = proposals
  if (detected.length === 0 && unclear.length === 0) return null
  const disabled = pending || !onRevisionChange
  return (
    <DecisionSection
      icon={History}
      title={
        detected.length > 0
          ? t('folderUpload.revision.title', { count: detected.length })
          : t('folderUpload.revision.possibleTitle', { count: unclear.length })
      }
      data-testid="folder-upload-revisions"
    >
      <DecisionNote>{t('folderUpload.revision.consequence')}</DecisionNote>

      {detected.length > 0 && (
        <DetectedProposals proposals={proposals} disabled={disabled} destination={destination} onRevisionChange={onRevisionChange} />
      )}

      {unclear.length > 0 && (
        <DecisionSubgroup
          title={t('folderUpload.revision.unclearTitle', { count: unclear.length })}
          data-testid="folder-upload-revisions-unclear"
        >
          <DecisionNote>{t('folderUpload.revision.unclearHint')}</DecisionNote>
          {unclear.map((file, index) => (
            <div key={`${index}:${file.originPath}`} data-testid="folder-upload-revision-unclear-row">
              <DecisionRow
                muted={!file.revisionOf.chosen}
                control={<ProposalBox file={file} disabled={disabled} onRevisionChange={onRevisionChange} />}
                title={<DecisionFileName name={file.file.name} />}
                detail={unclearReason(t, file)}
              />
              {file.revisionOf.candidates.length > 1 && (
                <DecisionRowExtra>
                  <CandidatePick file={file} disabled={disabled} onRevisionChange={onRevisionChange} />
                </DecisionRowExtra>
              )}
            </div>
          ))}
        </DecisionSubgroup>
      )}
    </DecisionSection>
  )
}

function unclearReason(t: Translate, { revisionOf }: ProposedFile): string {
  const name = revisionOf.of.name
  if (!revisionOf.newer) return t('folderUpload.revision.reasonNotNewer', { name })
  if (revisionOf.candidates.length > 1 || revisionOf.higherIndex) return t('folderUpload.revision.reasonSeveral')
  return t('folderUpload.revision.reasonNoHigherIndex', { name })
}

function DetectedProposals({
  proposals,
  disabled,
  destination,
  onRevisionChange,
}: {
  proposals: RevisionProposals
  disabled: boolean
  destination: string
  onRevisionChange?: (change: RevisionChange) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { detected, master, ticked } = proposals
  const runs = groupByFolder(detected)
  const masterLabel =
    master === 'all'
      ? t('folderUpload.revision.masterAll', { count: detected.length })
      : master === 'some'
        ? t('folderUpload.revision.masterSome', { ticked, count: detected.length })
        : t('folderUpload.revision.masterNone', { count: detected.length })
  return (
    <div data-testid="folder-upload-revisions-detected">
      <DecisionBar>
        <DecisionRow
          control={
            <Checkbox
              checked={master === 'all' ? true : master === 'some' ? 'indeterminate' : false}
              onCheckedChange={() => onRevisionChange?.({ files: detected.map((file) => file.file), chosen: masterTarget(master) })}
              disabled={disabled}
              aria-label={masterLabel}
              data-testid="folder-upload-revision-master"
            />
          }
          title={
            <span className="font-medium tabular-nums" data-testid="folder-upload-revision-master-label">
              {masterLabel}
            </span>
          }
          detail={t('folderUpload.revision.seriesReason')}
        />
      </DecisionBar>
      {runs.map((run) => (
        <div key={run.folder} role="group" aria-label={run.folder || destination}>
          {(runs.length > 1 || run.folder !== '') && (
            <DecisionGroupLabel count={run.files.length}>
              <MiddleTruncate text={run.folder || destination} tail={24} />
            </DecisionGroupLabel>
          )}
          {run.files.map((file, index) => (
            <DecisionRow
              key={`${index}:${file.originPath}`}
              data-testid="folder-upload-revision-row"
              muted={!file.revisionOf.chosen}
              control={<ProposalBox file={file} disabled={disabled} onRevisionChange={onRevisionChange} />}
              title={<DecisionFileName name={file.file.name} />}
              detail={
                <DecisionTarget
                  prefix={t('folderUpload.revision.ofPrefix')}
                  name={file.revisionOf.of.name}
                  label={file.revisionOf.of.label}
                />
              }
            />
          ))}
        </div>
      ))}
    </div>
  )
}
