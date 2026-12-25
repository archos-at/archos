'use client'

import { File, FileText, Image as ImageIcon, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { documentStatusFacts, type DocumentStatusVariant } from '@/lib/documents/document-status'
import {
  surfaceStateLabel,
  surfaceStateOf,
  surfaceStateVariant,
  type SurfaceState,
} from '@/lib/documents/surface-state'
import { useLocale, useTranslations } from '@/i18n'
import type { Translator } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { InFlight } from '@/lib/documents/in-flight'
import { cn } from '@/lib/utils'
import { isPageFile, type ListedDocument } from '../document-kind'
import { findableDetail, inFlightLabel, retryAtLine, waitsItsTurn } from '../lib/in-flight-wording'
import { IngestionGlyph } from './ingestion-atoms'

export function fileTypeIcon(contentType: string | null | undefined, filename?: string): LucideIcon {
  const type = (contentType ?? '').toLowerCase()
  const name = (filename ?? '').toLowerCase()
  if (type.startsWith('image/')) return ImageIcon
  if (
    type === 'application/pdf' ||
    type.startsWith('text/') ||
    type.includes('word') ||
    /\.(pdf|docx?|txt|md)$/.test(name)
  ) {
    return FileText
  }
  return File
}

export type StatusVariant = DocumentStatusVariant

export function documentStatusVariant(status: string | null | undefined): StatusVariant {
  return surfaceStateVariant(surfaceStateOf(status))
}

export function isSettlingStatus(status: string | null | undefined): boolean {
  return documentStatusFacts(status)?.phase === 'in-flight'
}

export function isCitableStatus(status: string | null | undefined): boolean {
  return documentStatusFacts(status)?.variant === 'success'
}

export function isFailedStatus(status: string | null | undefined): boolean {
  return documentStatusFacts(status)?.variant === 'destructive'
}

export function showsStatusBadge(file: ListedDocument & { status?: string | null }): boolean {
  if (!file.status || isCitableStatus(file.status)) return false
  return !isPageFile(file) || isFailedStatus(file.status) || isHeldStatus(file.status)
}

export function failedWithPreviousVersion(file: {
  status?: string | null
  versionCount?: number | null
}): boolean {
  return isFailedStatus(file.status) && (file.versionCount ?? 0) > 1
}

export function isNeverIndexed(file: { status?: string | null }): boolean {
  return isNeverIndexedStatus(file.status)
}

export function isHeldStatus(status: string | null | undefined): boolean {
  return surfaceStateOf(status) === 'held'
}

export function isCitable(file: { status?: string | null }): boolean {
  return isCitableStatus(file.status)
}

/** A page is read by whoever opens it, so nobody waits for the agent to have read it first. */
export function isReadyToAskAbout(file: ListedDocument & { status?: string | null }): boolean {
  return isCitable(file) || (isPageFile(file) && !isHeldStatus(file.status))
}

export function isNeverIndexedStatus(status: string | null | undefined): boolean {
  const facts = documentStatusFacts(status)
  return facts !== null && facts.variant === 'secondary' && facts.phase === 'terminal'
}

function labelOfState(state: SurfaceState, status: string | null | undefined, t: Translator): string {
  if (state === 'unknown' && status) console.warn(`[document-status] Undeclared status "${status}", rendering as unknown`)
  return surfaceStateLabel(state, t)
}

export function documentStatusLabel(status: string | null | undefined, t: Translator): string {
  return labelOfState(surfaceStateOf(status), status, t)
}

interface DocumentStatusBadgeProps {
  status: string | null | undefined
  className?: string
  title?: string
  inFlight?: InFlight | null
}

export function DocumentStatusBadge({ status, className, title, inFlight }: DocumentStatusBadgeProps) {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const state = surfaceStateOf(status)
  const variant = surfaceStateVariant(state)
  const stage = documentStatusFacts(status)?.phase === 'in-flight' ? inFlight : null
  const label = inFlightLabel(stage, t) ?? labelOfState(state, status, t)
  const more = retryAtLine(stage, t, locale) ?? findableDetail(stage, t)
  return (
    <Badge
      variant={variant === 'destructive' ? 'danger' : variant === 'info' ? 'secondary' : variant}
      data-variant={variant}
      className={cn('shrink-0', className)}
      title={title ?? (more ? `${label} · ${more}` : label)}
    >
      {/* Icon + word: the glyph is what tells „Wartet" from „Wird gelesen"
          and „Abgelegt" from „Unbekannt" (each pair one grey). */}
      <IngestionGlyph mark={waitsItsTurn(stage) ? 'queued' : state} />
      {/* The word gives way, the glyph never does. A caller that caps the
          badge (the Files list's status column) gets an ellipsis at the end
          of the word; the badge's own centring clipped „Wartet · Lesedienst
          ausgelastet" at both edges. */}
      <span className="min-w-0 truncate">{label}</span>
    </Badge>
  )
}
