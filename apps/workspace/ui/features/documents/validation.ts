import type { FileUploadConfig } from '@/shared/context'
import { IMAGE_EXTENSIONS, uploadExtensionOf } from '@/shared/config/file-upload'
import { PROJECT_ONLY_EXTENSIONS } from '@/shared/config/project-formats'
import { isIfcFilename } from '@/lib/bim/types'
import { ZIP_MIME_TYPES } from './lib/zip-types'
import { MAIL_ARCHIVE_MIME_TYPES } from './lib/mail-archive'
import { formatBytes } from '@/lib/format'

export type FileValidationErrorCode = 'FILE_TOO_LARGE' | 'FILE_EMPTY' | 'INVALID_TYPE' | 'DUPLICATE_FILE'

export type BatchValidationErrorCode = 'TOTAL_SIZE_EXCEEDED' | 'MAX_FILES_EXCEEDED'

export type FileValidationReason = 'image-vlm-unavailable' | 'duplicate-in-batch'

export type ValidationMessageParams = Record<string, string>

export interface FileValidationError {
  file: File
  code: FileValidationErrorCode
  reason?: FileValidationReason
  params: ValidationMessageParams
}

export interface BatchValidationError {
  code: BatchValidationErrorCode
  params: ValidationMessageParams
}

export interface BatchValidationResult {
  validFiles: File[]
  fileErrors: FileValidationError[]
  batchErrors: BatchValidationError[]
}

export interface ValidationContext {
  existingTotalSize: number
  existingFileCount: number
  existingFileSizes: ReadonlyMap<string, number>
  durableCorpus?: boolean
  projectFolder?: boolean
}

function isImageFileName(fileName: string): boolean {
  const idx = fileName.lastIndexOf('.')
  if (idx <= 0) return false
  const ext = fileName.slice(idx).toLowerCase()
  return (IMAGE_EXTENSIONS as readonly string[]).includes(ext)
}

export function isValidFileExtension(fileName: string, config: FileUploadConfig): boolean {
  const parts = fileName.split('.')
  if (parts.length < 2) return false
  const acceptedExtensions = config.acceptedTypes.split(',').map((ext) => ext.toLowerCase().trim())
  const extension = '.' + parts.pop()?.toLowerCase()
  return acceptedExtensions.includes(extension)
}

export function isValidMimeType(mimeType: string, config: FileUploadConfig): boolean {
  if (!mimeType) return true
  const normalized = mimeType.toLowerCase()
  return config.acceptedMimeTypes.some((m) => m.toLowerCase() === normalized)
}

export type UploadRefusal =
  | { code: 'INVALID_TYPE'; reason?: 'image-vlm-unavailable' }
  | { code: 'FILE_TOO_LARGE'; limit: number }
  | { code: 'FILE_EMPTY' }

const PROJECT_ONLY_MIME = /dwg|dwf|dgn|acad|autocad|sketchup|rfc822|outlook|msword|ms-excel|ms-powerpoint|opendocument|rtf/i

export const withProjectFormatsAccepted = (accept: string): string => [accept, ...PROJECT_ONLY_EXTENSIONS].join(',')

export function uploadRefusal(
  file: Pick<File, 'name' | 'size'>,
  config: FileUploadConfig,
  { projectFolder = false }: { projectFolder?: boolean } = {}
): UploadRefusal | null {
  if (!isValidFileExtension(file.name, config) && !(projectFolder && config.projectFormats && PROJECT_ONLY_EXTENSIONS.includes(uploadExtensionOf(file.name)))) {
    return config.imageUploadBlockedReason === 'vlm-unavailable' && isImageFileName(file.name)
      ? { code: 'INVALID_TYPE', reason: 'image-vlm-unavailable' }
      : { code: 'INVALID_TYPE' }
  }
  if (file.size === 0) return { code: 'FILE_EMPTY' }
  const limit = isIfcFilename(file.name) && config.maxIfcFileSize > 0 ? config.maxIfcFileSize : config.maxFileSize
  return file.size > limit ? { code: 'FILE_TOO_LARGE', limit } : null
}

export function validateFileUpload(
  files: File[],
  context: ValidationContext,
  config: FileUploadConfig,
  locale?: string
): BatchValidationResult {
  const fileErrors: FileValidationError[] = []
  const batchErrors: BatchValidationError[] = []
  const potentiallyValidFiles: File[] = []

  let addedSize = 0
  let replacingCount = 0
  const newFileNames = new Set<string>()

  for (const file of files) {
    if (!context.durableCorpus && newFileNames.has(file.name)) {
      fileErrors.push({
        file,
        code: 'DUPLICATE_FILE',
        reason: 'duplicate-in-batch',
        params: { name: file.name },
      })
      continue
    }

    const refusal = uploadRefusal(file, config, context)
    if (refusal?.code === 'INVALID_TYPE') {
      fileErrors.push({
        file,
        code: 'INVALID_TYPE',
        ...(refusal.reason ? { reason: refusal.reason } : {}),
        params: { name: file.name, accepted: config.acceptedTypes.split(',').join(', ') },
      })
      continue
    }

    if (refusal?.code === 'FILE_EMPTY') {
      fileErrors.push({
        file,
        code: 'FILE_EMPTY',
        params: { name: file.name },
      })
      continue
    }

    if (refusal?.code === 'FILE_TOO_LARGE') {
      fileErrors.push({
        file,
        code: 'FILE_TOO_LARGE',
        params: {
          name: file.name,
          size: formatBytes(file.size, locale),
          limit: formatBytes(refusal.limit, locale),
        },
      })
      continue
    }

    potentiallyValidFiles.push(file)
    newFileNames.add(file.name)
    const replaced = context.durableCorpus ? undefined : context.existingFileSizes.get(file.name)
    if (replaced !== undefined) replacingCount += 1
    addedSize += file.size - (replaced ?? 0)
  }

  const totalSize = context.existingTotalSize + addedSize
  const totalCount = context.existingFileCount + potentiallyValidFiles.length - replacingCount

  const carriesIfc =
    potentiallyValidFiles.some((file) => isIfcFilename(file.name)) ||
    [...context.existingFileSizes.keys()].some((name) => isIfcFilename(name))
  const totalCeiling =
    carriesIfc && config.maxIfcFileSize > config.maxTotalSize
      ? config.maxIfcFileSize
      : config.maxTotalSize

  if (!context.durableCorpus && totalSize > totalCeiling) {
    const availableSpace = Math.max(0, totalCeiling - context.existingTotalSize)
    batchErrors.push({
      code: 'TOTAL_SIZE_EXCEEDED',
      params: {
        total: formatBytes(totalSize, locale),
        available: formatBytes(availableSpace, locale),
        limit: formatBytes(totalCeiling, locale),
        crowded: context.existingTotalSize > 0 ? 'yes' : 'no',
      },
    })
  }

  if (!context.durableCorpus && totalCount > config.maxFileCount) {
    const availableSlots = Math.max(0, config.maxFileCount - context.existingFileCount)
    batchErrors.push({
      code: 'MAX_FILES_EXCEEDED',
      params: {
        total: String(totalCount),
        available: String(availableSlots),
        limit: String(config.maxFileCount),
        crowded: context.existingFileCount > 0 ? 'yes' : 'no',
      },
    })
  }

  return {
    validFiles: batchErrors.length > 0 ? [] : potentiallyValidFiles,
    fileErrors,
    batchErrors,
  }
}

export function checkDraggedFilesSupported(
  dataTransfer: DataTransfer,
  config: FileUploadConfig,
  {
    allowZip = false,
    allowMailArchives = false,
    projectFolder = false,
  }: { allowZip?: boolean; allowMailArchives?: boolean; projectFolder?: boolean } = {}
): boolean {
  const items = Array.from(dataTransfer.items)
  for (const item of items) {
    if (item.kind !== 'file') continue
    if (allowZip && ZIP_MIME_TYPES.includes(item.type.toLowerCase())) continue
    if (allowMailArchives && MAIL_ARCHIVE_MIME_TYPES.includes(item.type.toLowerCase())) continue
    if (projectFolder && config.projectFormats && PROJECT_ONLY_MIME.test(item.type)) continue
    if (!isValidMimeType(item.type, config)) return false
  }
  return true
}
