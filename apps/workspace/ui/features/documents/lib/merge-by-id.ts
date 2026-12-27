import type { FileItem } from '../file-types'

export function mergeById(first: FileItem[], second: readonly FileItem[]): FileItem[] {
  const held = new Set(first.map((file) => file.id))
  const fresh = second.filter((file) => !held.has(file.id))
  return fresh.length === 0 ? first : [...first, ...fresh]
}
