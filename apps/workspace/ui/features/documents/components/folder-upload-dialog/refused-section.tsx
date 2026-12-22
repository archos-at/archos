import type { JSX } from 'react'
import { FileX2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatBytes } from '@/lib/format'
import { FOLDER_NAME_MAX_LENGTH, FOLDER_PATH_MAX_DEPTH, type FolderPathRefusal } from '@/lib/projects/folders'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import type { FolderUploadPlan, PlannedFile } from '../../lib/folder-upload-plan'
import { CopyPathsButton } from '../name-conflict/copy-paths-button'

type Translate = ReturnType<typeof useTranslations>

const FOLDER_PATH_COPY = {
  too_deep: { reason: 'folderUpload.refused.tooDeep', limit: FOLDER_PATH_MAX_DEPTH },
  reserved_name: { reason: 'folderUpload.refused.reservedFolder', limit: 0 },
  name_too_long: { reason: 'folderUpload.refused.longFolder', limit: FOLDER_NAME_MAX_LENGTH },
} as const satisfies Record<FolderPathRefusal, { reason: string; limit: number }>

export function RefusedSection({ plan }: { plan: FolderUploadPlan }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const refused = plan.files.filter((file) => file.action === 'refused')
  if (refused.length === 0) return null
  return (
    <Alert data-testid="folder-upload-refused">
      <FileX2 aria-hidden />
      <AlertTitle>{t('folderUpload.refused.title', { count: refused.length })}</AlertTitle>
      <AlertDescription className="min-w-0 grid-cols-[minmax(0,1fr)] justify-items-stretch gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-0 flex-1 basis-60">{t('folderUpload.refused.explain')}</p>
          <CopyPathsButton paths={refused.map((file) => file.originPath)} testId="folder-upload-refused-copy" />
        </div>
        {refusedGroups(refused).map((files) => {
          const folder = sharedFolder(files)
          return (
            <div key={reasonKey(files[0])} className="min-w-0 space-y-1">
              <p className="text-foreground font-medium" data-testid="folder-upload-refused-reason">
                {groupReason(files, t, locale)}
                {folder && <span className="text-muted-foreground font-normal"> · {folder.split('/').slice(1).slice(-2).join(' / ')}</span>}
              </p>
              <ul className="space-y-0.5 text-xs">
                {files.map((file, index) => (
                  <li key={`${index}:${file.originPath}`} title={file.originPath} className="flex min-w-0 items-baseline gap-2">
                    <MiddleTruncate text={folder ? file.originPath.slice(folder.length + 1) : file.originPath} tail={32} className="min-w-0 flex-1 font-mono" />
                    {file.refusal?.code === 'FILE_TOO_LARGE' && (
                      <span className="shrink-0 tabular-nums">{formatBytes(file.file.size, locale)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </AlertDescription>
    </Alert>
  )
}

/** The subfolder several files share, so that the list needs to name it only once. */
function sharedFolder(files: readonly PlannedFile[]): string | null {
  const folderOf = (file: PlannedFile): string => file.originPath.slice(0, Math.max(0, file.originPath.lastIndexOf('/')))
  const folder = folderOf(files[0])
  return files.length > 1 && folder.includes('/') && files.every((file) => folderOf(file) === folder) ? folder : null
}

function reasonKey({ refusal }: PlannedFile): string {
  if (refusal?.code === 'FILE_TOO_LARGE') return `${refusal.code}:${refusal.limit}`
  if (refusal?.code === 'FOLDER_PATH') return `${refusal.code}:${refusal.reason}`
  if (refusal?.code === 'FILE_EMPTY') return refusal.code
  return refusal?.reason ?? 'type'
}

function groupedBy(files: readonly PlannedFile[], keyOf: (file: PlannedFile) => string): Map<string, PlannedFile[]> {
  const groups = new Map<string, PlannedFile[]>()
  for (const file of files) groups.set(keyOf(file), [...(groups.get(keyOf(file)) ?? []), file])
  return groups
}

function refusedGroups(refused: readonly PlannedFile[]): PlannedFile[][] {
  return [...groupedBy(refused, reasonKey).values()]
}

function groupReason(files: readonly PlannedFile[], t: Translate, locale: string): string {
  const count = files.length
  const refusal = files[0].refusal
  if (refusal?.code === 'FILE_TOO_LARGE') {
    return t('folderUpload.refused.tooLarge', { count, limit: formatBytes(refusal.limit, locale) })
  }
  if (refusal?.code === 'FOLDER_PATH') {
    const { reason, limit } = FOLDER_PATH_COPY[refusal.reason]
    return t(reason, { count, limit })
  }
  if (refusal?.code === 'FILE_EMPTY') return t('folderUpload.refused.empty', { count })
  if (refusal?.reason === 'image-vlm-unavailable') return t('errors.imageVlmUnavailable')
  return typeReason(files, t)
}

function typeReason(files: readonly PlannedFile[], t: Translate): string {
  const types = groupedBy(files, (file) => uploadExtensionOf(file.file.name) || t('folderUpload.refused.noExtension'))
  const extensions = [...types].map(([type, same]) => (same.length > 1 ? `${type} (${same.length})` : type)).join(', ')
  return t('folderUpload.refused.types', { count: types.size, extensions })
}
