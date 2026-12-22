import type { JSX } from 'react'
import { useMemo } from 'react'
import { File, Files, FileX2, Folder, RefreshCw, ShieldCheck } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { FileFigure } from '@/components/ui/file-figure'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FolderUploadCounts, FolderUploadPlan } from '../../lib/folder-upload-plan'
import type { ConflictRow } from '../../lib/name-conflict'
import type { RevisionChange } from '../../lib/revision-proposals'
import type { ConflictChange } from '../../hooks/use-upload-decision'
import { NameConflictList } from '../name-conflict/name-conflict-list'
import { DecisionNote, DecisionSection } from '../upload-decision-atoms'
import { PlanDetails } from './plan-details'
import { RevisionSection } from './revision-section'
import { ScreeningSection } from './screening-section'
import { RefusedSection } from './refused-section'

export function BatchPlan({
  plan,
  counts,
  isFolder,
  pending,
  destination,
  onReleaseChange,
  onRevisionChange,
  onConflictChange,
}: {
  plan: FolderUploadPlan
  counts: FolderUploadCounts
  isFolder: boolean
  pending: boolean
  destination: string
  onReleaseChange?: (file: File, released: boolean) => void
  onRevisionChange?: (change: RevisionChange) => void
  onConflictChange?: (change: ConflictChange) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const skipped = plan.files.length - counts.uploading
  return (
    <div className="space-y-6 pb-6">
      <div>
        <FileFigure
          compact
          value={counts.uploading.toLocaleString(locale)}
          of={t('folderUpload.ofFiles', { count: plan.files.length, shown: plan.files.length.toLocaleString(locale) })}
          label={t('folderUpload.figure', { uploading: counts.uploading, total: plan.files.length })}
          legend={false}
          parts={[
            { key: 'uploading', count: counts.uploading, label: '', state: 'full' },
            { key: 'skipped', count: skipped, label: '', state: 'skipped' },
          ]}
        />
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
          <PlanCount icon={File} count={counts.new} label={t('folderUpload.counts.new')} testId="folder-upload-count-new" />
          <PlanCount icon={RefreshCw} count={counts.update} label={t('folderUpload.counts.update')} testId="folder-upload-count-update" />
          <PlanCount icon={ShieldCheck} count={counts.unchanged} label={t('folderUpload.counts.unchanged')} testId="folder-upload-count-unchanged" />
          <PlanCount icon={FileX2} count={skipped - counts.unchanged} label={t('folderUpload.counts.skipped')} testId="folder-upload-count-skipped" />
          {isFolder && (
            <PlanCount
              icon={Folder}
              count={counts.foldersCreated}
              label={t('folderUpload.counts.foldersCreated', { count: counts.foldersCreated })}
              testId="folder-upload-count-folders"
              secondary={counts.foldersMatched > 0 ? t('folderUpload.counts.foldersMatched', { count: counts.foldersMatched }) : undefined}
            />
          )}
        </ul>
        {counts.update === 0 && counts.unchanged === 0 && (
          <p className="text-muted-foreground mt-2 text-sm">{t('folderUpload.noneHere')}</p>
        )}
      </div>

      {/* The decision comes right after the numbers: it is what the reader is here for. */}
      <ConflictSection plan={plan} pending={pending} onConflictChange={onConflictChange} />

      <RevisionSection plan={plan} pending={pending} destination={destination} onRevisionChange={onRevisionChange} />

      <ScreeningSection plan={plan} pending={pending} onReleaseChange={onReleaseChange} />

      <RefusedSection plan={plan} />

      <PlanDetails plan={plan} />
    </div>
  )
}

function ConflictSection({
  plan,
  pending,
  onConflictChange,
}: {
  plan: FolderUploadPlan
  pending: boolean
  onConflictChange?: (change: ConflictChange) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const rows = useMemo<ConflictRow[]>(
    () =>
      plan.files.flatMap((file, index) =>
        file.conflict
          ? [
              {
                key: String(index),
                path: file.originPath,
                name: file.file.name,
                existingName: file.existingName,
                within: file.conflict.within,
                choice: file.conflict.choice,
                keepBothAs: file.conflict.keepBothAs,
              },
            ]
          : []
      ),
    [plan.files]
  )
  if (rows.length === 0) return null
  const held = rows.filter((row) => row.within === 'folder').length
  const inDrop = rows.length - held
  return (
    <DecisionSection icon={Files} title={t('folderUpload.conflicts.title', { count: rows.length })} data-testid="folder-upload-conflicts">
      {held > 0 && <DecisionNote>{t('folderUpload.conflicts.heldNote', { count: held })}</DecisionNote>}
      {inDrop > 0 && <DecisionNote>{t('folderUpload.conflicts.dropNote', { count: inDrop })}</DecisionNote>}
      <NameConflictList
        rows={rows}
        operation="upload"
        disabled={pending}
        onChoose={
          onConflictChange
            ? (keys, choice) => onConflictChange({ files: keys.map((key) => plan.files[Number(key)].file), choice })
            : undefined
        }
      />
    </DecisionSection>
  )
}

function PlanCount({
  icon: Icon,
  count,
  label,
  secondary,
  testId,
}: {
  icon: LucideIcon
  count: number
  label: string
  secondary?: string
  testId: string
}): JSX.Element | null {
  const { locale } = useLocale()
  if (count <= 0) return null
  return (
    <li className="flex items-center gap-2" data-testid={testId}>
      <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <span className="font-medium tabular-nums">{count.toLocaleString(locale)}</span>
      <span className="text-muted-foreground">{[label, secondary].filter(Boolean).join(' · ')}</span>
    </li>
  )
}
