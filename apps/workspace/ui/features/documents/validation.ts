import type { FileUploadConfig } from '@/shared/context'
import { IMAGE_EXTENSIONS } from '@/shared/config/file-upload'
import { isIfcFilename } from '@/lib/bim/types'
import { ZIP_MIME_TYPES } from './lib/zip-types'
import { MAIL_ARCHIVE_MIME_TYPES } from './lib/mail-archive'
import {
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_MAX_TOTAL_SIZE,
  DEFAULT_MAX_FILE_COUNT,
  DEFAULT_ACCEPTED_FILE_TYPES,
  DEFAULT_ACCEPTED_MIME_TYPES,
} from './constants'
import { formatBytes } from '@/lib/format'

export type FileValidationErrorCode = 'FILE_TOO_LARGE' | 'FILE_EMPTY' | 'INVALID_TYPE' | 'DUPLICATE_FILE'

export type BatchValidationErrorCode = 'TOTAL_SIZE_EXCEEDED' | 'MAX_FILES_EXCEEDED'

export type FileValidationReason = 'image-vlm-unavailable' | 'duplicate-in-batch'

export type ValidationMessageParams = Record<string, string>

export interface FileValidationError {
  file: File
  code: FileValidationErrorCode
  message: string
  reason?: FileValidationReason
  params: ValidationMessageParams
}

export interface BatchValidationError {
  code: BatchValidationErrorCode
  message: string
  params: ValidationMessageParams
}

export interface BatchValidationResult {
  valid: boolean
  canUpload: boolean
  validFiles: File[]
  fileErrors: FileValidationError[]
  batchErrors: BatchValidationError[]
  summary: string | null
}

export interface ValidationContext {
  existingTotalSize: number
  existingFileCount: number
  existingFileSizes: ReadonlyMap<string, number>
  durableCorpus?: boolean
}

const DEFAULT_CONFIG: FileUploadConfig = {
  acceptedTypes: DEFAULT_ACCEPTED_FILE_TYPES,
  acceptedMimeTypes: DEFAULT_ACCEPTED_MIME_TYPES,
  maxTotalSizeMB: 100,
  maxFileSize: DEFAULT_MAX_FILE_SIZE,
  maxIfcFileSize: 0,
  maxTotalSize: DEFAULT_MAX_TOTAL_SIZE,
  maxFileCount: DEFAULT_MAX_FILE_COUNT,
  fileExpirationCheckIntervalHours: 0,
}

function isImageFileName(fileName: string): boolean {
  const idx = fileName.lastIndexOf('.')
  if (idx <= 0) return false
  const ext = fileName.slice(idx).toLowerCase()
  return (IMAGE_EXTENSIONS as readonly string[]).includes(ext)
}

export function isValidFileExtension(
  fileName: string,
  config: FileUploadConfig = DEFAULT_CONFIG
): boolean {
  const parts = fileName.split('.')
  if (parts.length < 2) return false
  const acceptedExtensions = config.acceptedTypes.split(',').map((ext) => ext.toLowerCase().trim())
  const extension = '.' + parts.pop()?.toLowerCase()
  return acceptedExtensions.includes(extension)
}

export function isValidMimeType(
  mimeType: string,
  config: FileUploadConfig = DEFAULT_CONFIG
): boolean {
  if (!mimeType) return true
  const normalized = mimeType.toLowerCase()
  return config.acceptedMimeTypes.some((m) => m.toLowerCase() === normalized)
}

export type UploadRefusal =
  | { code: 'INVALID_TYPE'; reason?: 'image-vlm-unavailable' }
  | { code: 'FILE_TOO_LARGE'; limit: number }
  | { code: 'FILE_EMPTY' }

export function uploadRefusal(
  file: Pick<File, 'name' | 'size'>,
  config: FileUploadConfig = DEFAULT_CONFIG
): UploadRefusal | null {
  if (!isValidFileExtension(file.name, config)) {
    return config.imageUploadBlockedReason === 'vlm-unavailable' && isImageFileName(file.name)
      ? { code: 'INVALID_TYPE', reason: 'image-vlm-unavailable' }
      : { code: 'INVALID_TYPE' }
  }
  if (file.size === 0) return { code: 'FILE_EMPTY' }
  const limit = isIfcFilename(file.name) && config.maxIfcFileSize > 0 ? config.maxIfcFileSize : config.maxFileSize
  return file.size > limit ? { code: 'FILE_TOO_LARGE', limit } : null
}

export function createEmptyValidationContext(): ValidationContext {
  return {
    existingTotalSize: 0,
    existingFileCount: 0,
    existingFileSizes: new Map(),
  }
}

export function validateFileUpload(
  files: File[],
  context: ValidationContext = createEmptyValidationContext(),
  config: FileUploadConfig = DEFAULT_CONFIG,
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
        message: `"${file.name}" is included multiple times`,
        params: { name: file.name },
      })
      continue
    }

    const refusal = uploadRefusal(file, config)
    if (refusal?.code === 'INVALID_TYPE') {
      const isImageBlockedByVlm = refusal.reason === 'image-vlm-unavailable'
      fileErrors.push({
        file,
        code: 'INVALID_TYPE',
        message: isImageBlockedByVlm
          ? `"${file.name}" needs a configured vision model (VLM) to upload.`
          : `"${file.name}" is not a supported file type. Accepted: ${config.acceptedTypes}`,
        ...(refusal.reason ? { reason: refusal.reason } : {}),
        params: { name: file.name, accepted: config.acceptedTypes },
      })
      continue
    }

    if (refusal?.code === 'FILE_EMPTY') {
      fileErrors.push({
        file,
        code: 'FILE_EMPTY',
        message: `"${file.name}" is empty (0 bytes). Upload it again.`,
        params: { name: file.name },
      })
      continue
    }

    if (refusal?.code === 'FILE_TOO_LARGE') {
      fileErrors.push({
        file,
        code: 'FILE_TOO_LARGE',
        message: `"${file.name}" is ${formatBytes(file.size, locale)}, exceeds ${formatBytes(refusal.limit, locale)} limit`,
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
      message:
        context.existingTotalSize > 0
          ? `Total size would be ${formatBytes(totalSize, locale)}. Only ${formatBytes(availableSpace, locale)} available (${formatBytes(totalCeiling, locale)} limit).`
          : `Total size ${formatBytes(totalSize, locale)} exceeds ${formatBytes(totalCeiling, locale)} limit.`,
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
      message:
        context.existingFileCount > 0
          ? `Would have ${totalCount} files. Only ${availableSlots} more allowed (${config.maxFileCount} max).`
          : `${totalCount} files exceeds the ${config.maxFileCount} file limit.`,
      params: {
        total: String(totalCount),
        available: String(availableSlots),
        limit: String(config.maxFileCount),
        crowded: context.existingFileCount > 0 ? 'yes' : 'no',
      },
    })
  }

  const hasBatchErrors = batchErrors.length > 0
  const hasFileErrors = fileErrors.length > 0
  const isValid = !hasBatchErrors && !hasFileErrors && potentiallyValidFiles.length > 0
  const canUpload = !hasBatchErrors && potentiallyValidFiles.length > 0

  let summary: string | null = null
  if (hasFileErrors || hasBatchErrors) {
    const parts: string[] = []

    if (hasFileErrors) {
      const fileErrorSummary =
        fileErrors.length === 1 ? fileErrors[0].message : `${fileErrors.length} files have issues`
      parts.push(fileErrorSummary)
    }

    if (hasBatchErrors) {
      parts.push(...batchErrors.map((e) => e.message))
    }

    summary = parts.join(' ')
  }

  return {
    valid: isValid,
    canUpload,
    validFiles: hasBatchErrors ? [] : potentiallyValidFiles,
    fileErrors,
    batchErrors,
    summary,
  }
}

export function checkDraggedFilesSupported(
  dataTransfer: DataTransfer,
  config: FileUploadConfig = DEFAULT_CONFIG,
  { allowZip = false, allowMailArchives = false }: { allowZip?: boolean; allowMailArchives?: boolean } = {}
): boolean {
  const items = Array.from(dataTransfer.items)
  for (const item of items) {
    if (item.kind !== 'file') continue
    if (allowZip && ZIP_MIME_TYPES.includes(item.type.toLowerCase())) continue
    if (allowMailArchives && MAIL_ARCHIVE_MIME_TYPES.includes(item.type.toLowerCase())) continue
    if (!isValidMimeType(item.type, config)) return false
  }
  return true
}
