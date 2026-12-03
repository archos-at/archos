'use client'

import { useId, useState, type JSX } from 'react'
import Link from 'next/link'
import { ArrowRight, FileText, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import type { Translator } from '@/i18n/translate'
import {
  MAX_CHECK_POINTS,
  MAX_POINT_TEXT,
  MAX_PURPOSE,
  PLAN_CHECK_FOCUS,
  planCheckAppPath,
  type CheckDocumentView,
  type PlanCheckFocus,
  type PlanCheckView,
  type UpdatePlanCheckRequest,
} from '@/lib/plan-checks/wire'
import { FocusChips } from './focus-chips'
import { StatusChip } from './status-chip'

export interface PlanCheckPlanProps {
  check: PlanCheckView
  busy: 'start' | 'cancel' | 'save' | null
  errorKey: string | null
  onStart: () => void
  onDiscard: () => void
  onSave: (patch: UpdatePlanCheckRequest) => Promise<boolean>
  /** Set where the plan is not already on the check's own page: its link to it. */
  showOpen?: boolean
  heading?: boolean
}

export function revisionText(document: CheckDocumentView, t: Translator): string {
  const which = document.isCurrentVersion ? t('revisionCurrent') : t('revisionOlder')
  return document.versionNumber ? `${t('revision', { number: document.versionNumber })} · ${which}` : which
}

function pagesText(pages: number[] | null, t: Translator): string {
  return pages ? t('somePages', { pages: pages.join(', ') }) : t('allPages')
}

function ComparedFiles({ documents }: { documents: CheckDocumentView[] }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  return (
    <ul className="flex flex-col" data-testid="plan-check-files">
      {documents.map((document) => (
        <li key={document.documentId} className="flex items-start gap-3 py-2">
          <FileText className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-name truncate">{document.name}</p>
            <p className="text-meta text-muted-foreground">
              {[revisionText(document, t), t(`role.${document.role}`), pagesText(document.pages, t)].join(' · ')}
            </p>
            {document.note && <p className="text-meta text-muted-foreground mt-0.5">{document.note}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

export interface DraftPoint {
  key: string
  text: string
}

let nextDraftKey = 0
export const draftPoint = (text: string): DraftPoint => ({ key: `point-${(nextDraftKey += 1)}`, text })

export function PointsEditor({
  points,
  onChange,
}: {
  points: DraftPoint[]
  onChange: (points: DraftPoint[]) => void
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2" data-testid="plan-check-points-editor">
        {points.map((point, index) => (
          <li key={point.key} className="flex items-center gap-2">
            <span className="text-muted-foreground w-5 shrink-0 text-right text-sm tabular-nums" aria-hidden>
              {index + 1}
            </span>
            <Input
              value={point.text}
              maxLength={MAX_POINT_TEXT}
              placeholder={t('plan.pointPlaceholder')}
              aria-label={t('plan.pointLabel', { number: index + 1 })}
              onChange={(event) =>
                onChange(points.map((entry) => (entry.key === point.key ? { ...entry, text: event.target.value } : entry)))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('plan.removePoint', { number: index + 1 })}
              data-attr="plan-check-point-remove"
              onClick={() => onChange(points.filter((entry) => entry.key !== point.key))}
            >
              <X aria-hidden />
            </Button>
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start gap-1.5"
        disabled={points.length >= MAX_CHECK_POINTS}
        onClick={() => onChange([...points, draftPoint('')])}
        data-testid="plan-check-add-point"
      >
        <Plus className="size-4" aria-hidden />
        {t('plan.addPoint')}
      </Button>
    </div>
  )
}

function notIncludedText(focus: readonly PlanCheckFocus[], t: Translator): string[] {
  const outside = focus.length > 0 ? PLAN_CHECK_FOCUS.filter((key) => !focus.includes(key)) : []
  return [
    ...(outside.length > 0 ? [t('plan.notIncludedFocus', { list: outside.map((key) => t(`focus.${key}`)).join(', ') })] : []),
    t('plan.notIncludedAlways'),
  ]
}

/** The check plan: what is compared, the focus, the check points, what not, the effort; and Start, Change, Discard. */
export function PlanCheckPlan({ check, busy, errorKey, onStart, onDiscard, onSave, showOpen = false, heading = true }: PlanCheckPlanProps): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const ids = { focus: useId(), points: useId(), purpose: useId(), heading: useId() }
  const [editing, setEditing] = useState(false)
  const draftOf = () => ({ focus: check.focus, points: check.points.map((point) => draftPoint(point.text)), purpose: check.purpose ?? '' })
  const [draft, setDraft] = useState(draftOf)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const planned = check.status === 'planned'

  const beginEdit = () => {
    setDraft(draftOf())
    setEditing(true)
  }
  const save = async () => {
    const points = draft.points.map((point) => point.text.trim()).filter(Boolean)
    const purpose = draft.purpose.trim()
    const saved = await onSave({ focus: draft.focus, points, purpose: purpose || null })
    if (saved) setEditing(false)
  }

  return (
    <section
      aria-labelledby={heading ? ids.heading : undefined}
      aria-label={heading ? undefined : t('plan.heading')}
      className="flex flex-col gap-6"
      data-testid="plan-check-plan"
    >
      {heading && (
        <header className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <SectionLabel>{t('plan.heading')}</SectionLabel>
            <StatusChip status={check.status} />
          </div>
          <h2 id={ids.heading} className="text-section">
            {check.title}
          </h2>
          <p className="text-meta text-muted-foreground">
            {[
              check.purpose,
              check.startedByKind === 'agent'
                ? t('plan.proposedBy')
                : check.startedByName
                  ? t('plan.createdBy', { name: check.startedByName })
                  : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>
      )}

      <div className="flex flex-col gap-1">
        <SectionLabel as="h3">{t('plan.compared')}</SectionLabel>
        <ComparedFiles documents={check.documents} />
      </div>

      <div className="flex flex-col gap-2">
        <SectionLabel as="h3" id={ids.focus}>
          {t('plan.focus')}
        </SectionLabel>
        {editing ? (
          <FocusChips value={draft.focus} onChange={(focus) => setDraft((now) => ({ ...now, focus }))} labelledBy={ids.focus} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {(check.focus.length > 0 ? check.focus : ['general' as const]).map((key) => (
              <Chip key={key}>{t(`focus.${key}`)}</Chip>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.purpose} className="text-muted-foreground text-xs font-medium">
            {t('dialog.purpose')}
          </Label>
          <Input
            id={ids.purpose}
            value={draft.purpose}
            maxLength={MAX_PURPOSE}
            placeholder={t('dialog.purposePlaceholder')}
            onChange={(event) => setDraft((now) => ({ ...now, purpose: event.target.value }))}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <SectionLabel as="h3" id={ids.points}>
          {t('plan.points')}
        </SectionLabel>
        {editing ? (
          <PointsEditor points={draft.points} onChange={(points) => setDraft((now) => ({ ...now, points }))} />
        ) : check.points.length > 0 ? (
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm marker:text-muted-foreground" aria-labelledby={ids.points}>
            {check.points.map((point) => (
              <li key={point.id}>{point.text}</li>
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground text-sm">{t('plan.noPoints')}</p>
        )}
      </div>

      {!editing && (
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <SectionLabel as="h3">{t('plan.notIncluded')}</SectionLabel>
            {notIncludedText(check.focus, t).map((line) => (
              <p key={line} className="text-muted-foreground text-sm">
                {line}
              </p>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <SectionLabel as="h3">{t('plan.effort')}</SectionLabel>
            <p className="text-sm" data-testid="plan-check-effort">
              {[
                t('plan.effortMinutes', { low: check.effort.minutes.low, high: check.effort.minutes.high }),
                check.effort.pages ? t('plan.effortPages', { pages: check.effort.pages }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-meta text-muted-foreground">{t('plan.effortHint')}</p>
          </div>
        </div>
      )}

      {errorKey && (
        <p role="alert" className="text-error text-sm" data-testid="plan-check-error">
          {t(errorKey)}
        </p>
      )}

      {planned ? (
        <footer className="flex flex-wrap items-center justify-end gap-3">
          {editing ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy === 'save'} data-attr="plan-check-edit-cancel">
                {t('plan.cancelEdit')}
              </Button>
              <Button type="button" onClick={() => void save()} disabled={busy === 'save'} data-testid="plan-check-save">
                {t('plan.save')}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                onClick={() => setConfirmDiscard(true)}
                disabled={busy !== null}
                data-testid="plan-check-discard"
              >
                {t('plan.discard')}
              </Button>
              <Button type="button" variant="secondary" onClick={beginEdit} disabled={busy !== null} data-testid="plan-check-edit">
                {t('plan.edit')}
              </Button>
              <Button type="button" onClick={onStart} disabled={busy !== null || !check.canStart} data-testid="plan-check-start">
                {busy === 'start' ? t('plan.starting') : t('plan.start')}
              </Button>
            </>
          )}
        </footer>
      ) : (
        showOpen && (
          <footer className="flex justify-end">
            <Button asChild variant="secondary" data-attr="plan-check-open">
              <Link href={planCheckAppPath(check.projectId, check.id)} data-testid="plan-check-open">
                {t('plan.open')}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
          </footer>
        )
      )}

      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={t('plan.discardConfirm')}
        confirmLabel={t('plan.discard')}
        cancelLabel={t('plan.cancelEdit')}
        tone="destructive"
        pending={busy === 'cancel'}
        onConfirm={() => {
          setConfirmDiscard(false)
          onDiscard()
        }}
      />
    </section>
  )
}
