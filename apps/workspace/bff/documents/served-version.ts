import { z } from 'zod'
import { ApiError } from '@/lib/api/api-error'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { versionBytesPassedScreening, type ScreeningFacts } from './document-reader'
import { OPEN_DOCUMENT_VERSION_STATES, type DocumentVersionState } from './lifecycle-vocabulary'

export const versionSelectorSchema = z.union([
  z
    .string()
    .regex(/^v[1-9]\d{0,5}$/)
    .transform((raw) => ({ number: Number(raw.slice(1)) }) as VersionSelector),
  z.guid().transform((id) => ({ id }) as VersionSelector),
])

export type VersionSelector = { readonly number: number } | { readonly id: string }

export interface ServableDocument extends ScreeningFacts {
  readonly fileId: string | null
  readonly contentType: string | null
  readonly versionId: string | null
}

type ServableVersion = Pick<
  DocumentVersion,
  'id' | 'versionNumber' | 'state' | 'fileId' | 'contentType' | 'contentHash' | 'screenedHash'
>

type ListedVersion = ServableVersion &
  Partial<Pick<DocumentVersion, 'titleBlockCode' | 'publishedAt' | 'createdAt' | 'changeNote'>>

export interface VersionHistoryEntry extends VersionRef {
  readonly isCurrent: boolean
  readonly readable: boolean
  readonly indexCode: string | null
  readonly signedOffAt: string | null
  readonly createdAt: string | null
  readonly changeNote: string | null
  readonly contentHash: string | null
}

export interface VersionRef {
  readonly versionId: string
  readonly versionNumber: number
  readonly versionState: DocumentVersionState
}

export interface ServedVersion {
  readonly indexCode: string | null
  readonly fileId: string
  readonly contentType: string | null
  readonly contentHash: string | null
  readonly versionId: string | null
  readonly versionNumber: number | null
  readonly versionState: DocumentVersionState | 'unversioned'
  readonly isCurrent: boolean
  readonly current: VersionRef | null
  readonly newerDraft: VersionRef | null
  readonly versionCount: number
}

export type VersionRefusal = 'no_such_version' | 'version_held' | 'no_bytes'

export type ServedVersionAnswer =
  | { readonly kind: 'served'; readonly served: ServedVersion }
  | { readonly kind: 'refused'; readonly reason: VersionRefusal }

const REFUSAL_MESSAGES: Record<VersionRefusal, string> = {
  no_such_version: 'This document has no such version',
  version_held: 'The bytes of this version have not passed screening',
  no_bytes: 'This version has no stored file',
}

export class VersionNotServedError extends ApiError {
  constructor(readonly reason: VersionRefusal) {
    super(404, 'NOT_FOUND', REFUSAL_MESSAGES[reason], { reason })
  }
}

const OPEN: ReadonlySet<string> = new Set(OPEN_DOCUMENT_VERSION_STATES)

const refOf = (version: ServableVersion): VersionRef => ({
  versionId: version.id,
  versionNumber: version.versionNumber,
  versionState: version.state,
})

export function currentVersionOf<Version extends ServableVersion>(
  document: ServableDocument,
  ordered: readonly Version[],
): Version | null {
  const pointed = ordered.find((version) => version.id === document.versionId)
  if (pointed) return pointed
  return [...ordered].reverse().find((version) => version.state === 'published') ?? null
}

function itemIsSignedOff(document: ServableDocument, ordered: readonly ServableVersion[]): boolean {
  return document.fileId !== null && !ordered.some((version) => version.fileId === document.fileId)
}

function chosen(
  ordered: readonly ListedVersion[],
  current: ListedVersion | null,
  selector: VersionSelector | undefined,
): ListedVersion | null {
  if (selector) {
    return ordered.find((version) => ('id' in selector ? version.id === selector.id : version.versionNumber === selector.number)) ?? null
  }
  return current ?? [...ordered].reverse().find((version) => OPEN.has(version.state)) ?? null
}

function servedItem(document: ServableDocument, ordered: readonly ListedVersion[], fileId: string): ServedVersion {
  const newerDraft = [...ordered].reverse().find((version) => OPEN.has(version.state))
  return {
    fileId,
    contentType: document.contentType,
    contentHash: document.contentHash,
    versionId: null,
    versionNumber: null,
    versionState: 'unversioned',
    indexCode: null,
    isCurrent: true,
    current: null,
    newerDraft: newerDraft ? refOf(newerDraft) : null,
    versionCount: ordered.length,
  }
}

export function selectServedVersion(
  document: ServableDocument,
  versions: readonly ListedVersion[],
  selector?: VersionSelector,
): ServedVersionAnswer {
  const ordered = [...versions].sort((a, b) => a.versionNumber - b.versionNumber)
  const currentVersion = currentVersionOf(document, ordered)
  if (!selector && !currentVersion && itemIsSignedOff(document, ordered)) {
    return { kind: 'served', served: servedItem(document, ordered, document.fileId as string) }
  }
  if (ordered.length === 0 && !selector) return { kind: 'refused', reason: 'no_bytes' }
  const version = chosen(ordered, currentVersion, selector)
  if (!version) return { kind: 'refused', reason: 'no_such_version' }
  if (!versionBytesPassedScreening(document, version)) return { kind: 'refused', reason: 'version_held' }
  const isCurrent = version.id === currentVersion?.id
  const fileId = version.fileId ?? (isCurrent ? document.fileId : null)
  if (!fileId) return { kind: 'refused', reason: 'no_bytes' }
  const newerDraft = [...ordered].reverse().find((other) => other.versionNumber > version.versionNumber && OPEN.has(other.state))
  return {
    kind: 'served',
    served: {
      fileId,
      contentType: version.contentType ?? document.contentType,
      contentHash: version.contentHash,
      versionId: version.id,
      versionNumber: version.versionNumber,
      versionState: version.state,
      indexCode: version.titleBlockCode ?? null,
      isCurrent,
      current: currentVersion ? refOf(currentVersion) : null,
      newerDraft: newerDraft ? refOf(newerDraft) : null,
      versionCount: ordered.length,
    },
  }
}

const isoOf = (value: Date | string | null | undefined): string | null =>
  value ? (value instanceof Date ? value.toISOString() : new Date(value).toISOString()) : null

export function versionHistory(document: ServableDocument, versions: readonly ListedVersion[]): VersionHistoryEntry[] {
  const current = currentVersionOf(document, [...versions].sort((a, b) => a.versionNumber - b.versionNumber))
  return [...versions]
    .sort((a, b) => b.versionNumber - a.versionNumber)
    .map((version) => ({
      ...refOf(version),
      isCurrent: version.id === current?.id,
      readable: versionBytesPassedScreening(document, version) && (version.fileId !== null || version.id === current?.id),
      indexCode: version.titleBlockCode ?? null,
      signedOffAt: isoOf(version.publishedAt),
      createdAt: isoOf(version.createdAt),
      changeNote: version.changeNote ?? null,
      contentHash: version.contentHash,
    }))
}
