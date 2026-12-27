import type { ProfileEvidence } from '@/lib/project-intake/types'

export function distinctSources(evidence: readonly ProfileEvidence[]): number {
  const sources = new Set<string>()
  for (const entry of evidence) {
    if (entry.kind === 'person') continue
    sources.add(entry.kind === 'document' ? `document:${entry.fileName.normalize('NFC').toLowerCase()}` : entry.kind)
  }
  return sources.size
}
