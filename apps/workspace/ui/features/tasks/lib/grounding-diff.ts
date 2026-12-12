import type {
  GroundingGuideline,
  GroundingSnapshot,
  SnapshotDocument,
  TaskGroundingView,
} from '@/lib/tasks/grounding'

export interface NewerDocument {
  documentId: string
  name: string
  readLabel: string | null
  versionLabel: string | null
}

export function newerSinceRun(
  grounding: TaskGroundingView | null,
  lastRun: GroundingSnapshot | null,
): NewerDocument[] {
  if (!grounding || !lastRun) return []
  const ran = new Map(lastRun.documents.map((doc) => [doc.documentId, doc]))
  const newer: NewerDocument[] = []
  for (const doc of grounding.documents) {
    const before = ran.get(doc.documentId)
    const now = doc.current
    if (!before || !now?.versionId || !before.versionId) continue
    if (now.versionId !== before.versionId) {
      newer.push({ documentId: doc.documentId, name: doc.name, readLabel: before.versionLabel, versionLabel: now.versionLabel })
    }
  }
  return newer
}

export interface GroundingChange {
  first: boolean
  same: boolean
  added: SnapshotDocument[]
  removed: SnapshotDocument[]
  newer: SnapshotDocument[]
  guidelinesAdded: GroundingGuideline[]
  guidelinesRemoved: GroundingGuideline[]
}

const guidelineKey = (guideline: GroundingGuideline): string => `${guideline.kind}:${guideline.id}`

export function groundingChange(
  previous: GroundingSnapshot | null,
  next: GroundingSnapshot | null,
): GroundingChange {
  const empty: GroundingChange = {
    first: previous === null,
    same: false,
    added: [],
    removed: [],
    newer: [],
    guidelinesAdded: [],
    guidelinesRemoved: [],
  }
  if (!next || !previous) return empty
  const before = new Map(previous.documents.map((doc) => [doc.documentId, doc]))
  const after = new Map(next.documents.map((doc) => [doc.documentId, doc]))
  const added = next.documents.filter((doc) => !before.has(doc.documentId))
  const removed = previous.documents.filter((doc) => !after.has(doc.documentId))
  const newer = next.documents.filter((doc) => {
    const was = before.get(doc.documentId)
    return was !== undefined && was.versionId !== doc.versionId
  })
  const beforeGuidelines = new Set(previous.guidelines.map(guidelineKey))
  const afterGuidelines = new Set(next.guidelines.map(guidelineKey))
  const guidelinesAdded = next.guidelines.filter((g) => !beforeGuidelines.has(guidelineKey(g)))
  const guidelinesRemoved = previous.guidelines.filter((g) => !afterGuidelines.has(guidelineKey(g)))
  const same =
    added.length === 0 &&
    removed.length === 0 &&
    newer.length === 0 &&
    guidelinesAdded.length === 0 &&
    guidelinesRemoved.length === 0
  return { first: false, same, added, removed, newer, guidelinesAdded, guidelinesRemoved }
}

export function latestVersionDate(snapshot: GroundingSnapshot): string | null {
  let latest: string | null = null
  for (const doc of snapshot.documents) {
    if (doc.versionAt && (latest === null || doc.versionAt > latest)) latest = doc.versionAt
  }
  return latest
}

export function versionsAsOf(run: { createdAt: string; grounding?: GroundingSnapshot | null }): string {
  return run.grounding?.pinnedFrom?.runAt ?? run.createdAt
}
