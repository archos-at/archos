const RESERVED_FOLDER_NAMES = new Set(['con', 'prn', 'aux', 'nul'])

export interface FolderNameValidationResult {
  ok: boolean
  name?: string
  error?: string
}

export const FOLDER_NAME_MAX_LENGTH = 120

export const FOLDER_PATH_MAX_DEPTH = 12

export const MAX_ENSURE_PATHS = 300

export type FolderPathRefusal = 'too_deep' | 'reserved_name' | 'name_too_long'

export const FOLDER_PATH_REFUSALS: Record<FolderPathRefusal, string> = {
  too_deep: `A folder path may be at most ${FOLDER_PATH_MAX_DEPTH} levels deep.`,
  reserved_name: 'Folder name is reserved.',
  name_too_long: `Folder name must be ${FOLDER_NAME_MAX_LENGTH} characters or fewer.`,
}

function folderNameRefusal(name: string): FolderPathRefusal | null {
  if (RESERVED_FOLDER_NAMES.has(name.toLowerCase())) return 'reserved_name'
  return name.length > FOLDER_NAME_MAX_LENGTH ? 'name_too_long' : null
}

export function normalizeFolderName(value: string): string {
  return value
    .replace(/[\\/\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function validateFolderName(value: string): FolderNameValidationResult {
  const name = normalizeFolderName(value)
  if (!name || name === '.') {
    return { ok: false, error: 'Folder name is required.' }
  }
  if (name === '..') {
    return { ok: false, error: 'Folder name cannot be . or ...' }
  }
  const refusal = folderNameRefusal(name)
  if (refusal) return { ok: false, error: FOLDER_PATH_REFUSALS[refusal] }
  return { ok: true, name }
}

export function normalizeFolderPath(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .split(/[\\/]+/)
    .map(normalizeFolderName)
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .join('/')
}

export function pathSegments(value: string | null | undefined): string[] {
  const normalized = normalizeFolderPath(value)
  return normalized ? normalized.split('/') : []
}

export function folderPathRefusal(value: string): FolderPathRefusal | null {
  const segments = pathSegments(value)
  if (segments.length > FOLDER_PATH_MAX_DEPTH) return 'too_deep'
  return segments.map(folderNameRefusal).find((refusal) => refusal !== null) ?? null
}

export function buildFolderPath(parentPath: string | null | undefined, name: string): string {
  const validated = validateFolderName(name)
  if (!validated.ok || !validated.name) {
    throw new Error(validated.error ?? 'Invalid folder name.')
  }
  const normalizedParent = normalizeFolderPath(parentPath)
  return normalizedParent ? `${normalizedParent}/${validated.name}` : validated.name
}

export function folderMatchKey(value: string): string {
  return normalizeFolderName(value).normalize('NFC').toLowerCase()
}

export function folderPathKey(path: string | null | undefined): string {
  return (path ?? '')
    .split('/')
    .map(folderMatchKey)
    .filter((segment) => segment.length > 0)
    .join('/')
}

export const FOLDER_DESCRIPTION_MAX_LENGTH = 500

export function normalizeFolderDescription(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return text ? text : null
}

export function subtreeOf(folderId: string, folders: readonly { id: string; parentId: string | null }[]): Set<string> {
  const subtree = new Set([folderId])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of folders) {
      if (folder.parentId && subtree.has(folder.parentId) && !subtree.has(folder.id)) {
        subtree.add(folder.id)
        grew = true
      }
    }
  }
  return subtree
}
