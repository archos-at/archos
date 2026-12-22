import type { JSX } from 'react'
import { FileX2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatBytes } from '@/lib/format'
import { FOLDER_NAME_MAX_LENGTH, FOLDER_PATH_MAX_DEPTH, type FolderPathRefusal } from '@/lib/projects/folders'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import type { FolderUploadPlan, PlannedFile } from '../../lib/folder-upload-plan'
import { CopyPathsButton } from '../name-conflict/copy-paths-button'

type Translate = ReturnType<typeof useTranslations>

const FOLDER_PATH_COPY = {
  too_deep: { reason: 'folderUpload.refused.tooDeep', row: 'folderUpload.refused.rowTooDeep', limit: FOLDER_PATH_MAX_DEPTH },
  reserved_name: { reason: 'folderUpload.refused.reservedFolder', row: 'folderUpload.refused.rowReservedFolder', limit: 0 },
  name_too_long: { reason: 'folderUpload.refused.longFolder', row: 'folderUpload.refused.rowLongFolder', limit: FOLDER_NAME_MAX_LENGTH },
} as const satisfies Record<FolderPathRefusal, { reason: string; row: string; limit: number }>

export function RefusedSection({ plan }: { plan: FolderUploadPlan }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const refused = plan.files.filter((file) => file.action === 'refused')
  if (refused.length === 0) return null
  return (
    <Alert data-testid="folder-upload-refused">
      <FileX2 aria-hidden />
      <AlertTitle>{t('folderUpload.refused.title', { count: refused.length })}</AlertTitle>
      <AlertDescription className="space-y-2">
        <span className="block">{t('folderUpload.refused.explain')}</span>
        {refusedReasons(refused, t, locale).map((reason) => (
          <span key={reason} className="block" data-testid="folder-upload-refused-reason">
            {reason}
          </span>
        ))}
        <CopyPathsButton paths={refused.map((file) => file.originPath)} testId="folder-upload-refused-copy" />
        <ul className="space-y-1 text-xs">
          {refused.map((file, index) => (
            <li key={`${index}:${file.originPath}`} className="min-w-0">
              <span className="block font-mono [overflow-wrap:anywhere]">{file.originPath}</span>
              <span className="block opacity-80">{rowReason(file, t, locale)}</span>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

function extensionLabel(file: PlannedFile, t: Translate): string {
  return uploadExtensionOf(file.file.name) || t('folderUpload.refused.noExtension')
}

function rowReason(file: PlannedFile, t: Translate, locale: string): string {
  const refusal = file.refusal
  if (refusal?.code === 'FILE_TOO_LARGE') {
    return t('folderUpload.refused.rowTooLarge', {
      size: formatBytes(file.file.size, locale),
      limit: formatBytes(refusal.limit, locale),
    })
  }
  if (refusal?.code === 'FOLDER_PATH') {
    const { row, limit } = FOLDER_PATH_COPY[refusal.reason]
    return t(row, { limit })
  }
  if (refusal?.code === 'FILE_EMPTY') return t('folderUpload.refused.rowEmpty')
  if (refusal?.reason === 'image-vlm-unavailable') return t('folderUpload.refused.rowImage')
  return t('folderUpload.refused.rowType', { extension: extensionLabel(file, t) })
}

function refusedReasons(refused: readonly PlannedFile[], t: Translate, locale: string): string[] {
  const types = new Map<string, number>()
  const limits = new Map<number, number>()
  const paths = new Map<FolderPathRefusal, number>()
  let images = 0
  let empty = 0
  for (const file of refused) {
    const refusal = file.refusal
    if (refusal?.code === 'FILE_TOO_LARGE') limits.set(refusal.limit, (limits.get(refusal.limit) ?? 0) + 1)
    else if (refusal?.code === 'FOLDER_PATH') paths.set(refusal.reason, (paths.get(refusal.reason) ?? 0) + 1)
    else if (refusal?.code === 'FILE_EMPTY') empty += 1
    else if (refusal?.reason === 'image-vlm-unavailable') images += 1
    else {
      const extension = extensionLabel(file, t)
      types.set(extension, (types.get(extension) ?? 0) + 1)
    }
  }
  const reasons: string[] = []
  if (types.size > 0) {
    const extensions = [...types].map(([extension, count]) => (count > 1 ? `${extension} (${count})` : extension)).join(', ')
    reasons.push(t('folderUpload.refused.types', { count: types.size, extensions }))
  }
  if (images > 0) reasons.push(t('errors.imageVlmUnavailable'))
  for (const [limit, count] of limits) {
    reasons.push(t('folderUpload.refused.tooLarge', { count, limit: formatBytes(limit, locale) }))
  }
  for (const [refused, count] of paths) {
    const { reason, limit } = FOLDER_PATH_COPY[refused]
    reasons.push(t(reason, { count, limit }))
  }
  if (empty > 0) reasons.push(t('folderUpload.refused.empty', { count: empty }))
  return reasons
}
