import { capturePosthog } from '@/lib/analytics/posthog'
import type { CompareMode } from '../types'

export type ComparedAs = CompareMode | 'text'

export function fileTypeOf(filename: string): string {
  const name = filename.trim().toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 && dot < name.length - 1 ? name.slice(dot + 1) : 'none'
}

export function captureRevisionCompared(mode: ComparedAs, filename: string): void {
  capturePosthog('revision_compared', { mode, file_type: fileTypeOf(filename) })
}
