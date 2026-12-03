'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, CircleAlert, CircleCheck, CircleHelp, EyeOff, FileDown, Info, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { setFindingAside, undoFindingSetAside, updateAnnotation } from '@/lib/annotations/client'
import type { SetAsideReason } from '@/lib/annotations/set-aside-wire'
import { projectProtocolHref } from '@/lib/annotations/project-types'
import type { PlanCheckClient } from '@/lib/plan-checks/client'
import type { FindingGroup, FindingView, PlanCheckView } from '@/lib/plan-checks/wire'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { usePlanCheck } from '../hooks/use-plan-check'
import { documentNameOf, findingSections, notCheckedPoints, reasonText, setAsideFindings } from '../lib/findings'
import { PlanCheckPlan } from './plan-check-plan'
import { NotRaisedEarlier, SetAsideLine, SetAsidePicker } from './set-aside'
import { StatusChip } from './status-chip'

const GROUP_GLYPH = {
  deviation: CircleAlert,
  undecidable: CircleHelp,
  not_read: EyeOff,
  note: Info,
  met: CircleCheck,
} as const satisfies Record<FindingGroup, unknown>

type Decision = { kind: 'take' } | { kind: 'setAside'; reason: SetAsideReason; note: string | null } | { kind: 'undo' }

function FindingRow({
  check,
  finding,
  onOpen,
  onDecide,
  deciding,
}: {
  check: PlanCheckView
  finding: FindingView
  onOpen: (finding: FindingView) => void
  onDecide: (finding: FindingView, decision: Decision) => Promise<boolean>
  deciding: boolean
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const Glyph = GROUP_GLYPH[finding.group]
  const document = documentNameOf(check, finding.documentId)
  const state = finding.setAside
    ? null
    : finding.status === 'proposed'
      ? t('view.statusProposed')
      : finding.status === 'dismissed'
        ? t('view.statusDiscarded')
        : finding.status === 'resolved'
          ? t('view.statusResolved')
          : t('view.statusTaken')
  const live = finding.status === 'proposed' || finding.status === 'open'
  const [undoFailed, setUndoFailed] = useState(false)
  const undo = async () => setUndoFailed(!(await onDecide(finding, { kind: 'undo' })))
  return (
    <li className="group/finding flex items-start gap-3 rounded-control px-2.5 py-2 hover:bg-hover" data-testid="plan-check-finding">
      <Glyph className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <button
          type="button"
          className="min-w-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-control"
          onClick={() => onOpen(finding)}
          data-attr="plan-check-finding-open"
          aria-label={t('view.findingLabel', { group: t(`view.groups.${finding.group}`), document, page: finding.page, text: finding.body })}
        >
          <p className={finding.setAside ? 'text-muted-foreground text-sm' : 'text-sm'}>{finding.body}</p>
          <p className="text-meta text-muted-foreground">
            {[t('view.mark', { number: finding.number }), document, t('view.page', { page: finding.page }), state].filter(Boolean).join(' · ')}
          </p>
        </button>
        {finding.setAside && (
          <SetAsideLine
            setAside={finding.setAside}
            number={finding.number}
            busy={deciding}
            onUndo={() => void undo()}
            failed={undoFailed}
          />
        )}
      </div>
      {live && (
        <span className="flex shrink-0 flex-wrap justify-end gap-1">
          {finding.status === 'proposed' && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-disabled={deciding || undefined}
              onClick={() => {
                if (!deciding) void onDecide(finding, { kind: 'take' })
              }}
              data-attr="plan-check-finding-take"
            >
              {t('view.take')}
            </Button>
          )}
          <SetAsidePicker
            number={finding.number}
            busy={deciding}
            onPick={(reason, note) => onDecide(finding, { kind: 'setAside', reason, note })}
          />
        </span>
      )}
    </li>
  )
}

/** Opens a place of a plan in the review: beside the page at desk width, the files' review on a phone. */
export type OpenPlace = (target: { documentId: string; annotationId?: string }) => void

async function decided(finding: FindingView, decision: Decision): Promise<void> {
  if (decision.kind === 'take') {
    await updateAnnotation(finding.documentId, finding.annotationId, { status: 'open', expectedStatus: 'proposed' })
  } else if (decision.kind === 'setAside') {
    await setFindingAside(finding.documentId, finding.annotationId, {
      reason: decision.reason,
      ...(decision.note ? { note: decision.note } : {}),
    })
  } else {
    await undoFindingSetAside(finding.documentId, finding.annotationId)
  }
}

function Findings({
  check,
  onReload,
  openPlace,
}: {
  check: PlanCheckView
  onReload: () => Promise<void>
  openPlace: OpenPlace
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const [deciding, setDeciding] = useState<string | null>(null)
  const sections = findingSections(check.findingList)
  const asideList = setAsideFindings(check.findingList)
  const open = (finding: FindingView) => openPlace({ documentId: finding.documentId, annotationId: finding.annotationId })
  const decide = async (finding: FindingView, decision: Decision): Promise<boolean> => {
    setDeciding(finding.annotationId)
    let done = true
    try {
      await decided(finding, decision)
    } catch {
      // A mark decided elsewhere in the meantime: the reload below shows it as it is now.
      done = false
    } finally {
      await onReload()
      setDeciding(null)
    }
    return done
  }
  const row = (finding: FindingView) => (
    <FindingRow
      key={finding.annotationId}
      check={check}
      finding={finding}
      onOpen={open}
      onDecide={decide}
      deciding={deciding === finding.annotationId}
    />
  )
  const earlier = <NotRaisedEarlier items={check.notRaised} documentName={(id) => documentNameOf(check, id)} />

  if (sections.length === 0 && asideList.length === 0) {
    const empty = check.status === 'running' ? 'view.emptyRunning' : check.status === 'planned' ? 'view.emptyPlanned' : 'view.emptyDone'
    return (
      <div className="flex flex-col gap-3">
        <EmptyState variant="bare" icon={check.status === 'running' ? MessagesSquare : CircleCheck} title={t(empty)} />
        {earlier}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-6" data-testid="plan-check-findings">
      {sections.map((section) => {
        const list = <ul className="-mx-2.5 flex flex-col">{section.findings.map(row)}</ul>
        const heading = (
          <>
            {t(`view.groups.${section.group}`)}
            <span className="text-muted-foreground ml-1.5 font-normal tabular-nums">{section.findings.length}</span>
          </>
        )
        return section.folded ? (
          <details key={section.group} className="group/fold" data-testid={`plan-check-group-${section.group}`}>
            <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-control text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <ChevronDown className="size-4 transition-transform group-open/fold:rotate-180 motion-reduce:transition-none" aria-hidden />
              {heading}
            </summary>
            <div className="mt-2">{list}</div>
          </details>
        ) : (
          <section key={section.group} aria-label={t(`view.groups.${section.group}`)} data-testid={`plan-check-group-${section.group}`}>
            <h3 className="text-name mb-1">{heading}</h3>
            {list}
          </section>
        )
      })}
      {asideList.length > 0 && (
        <section aria-label={t('setAside.section')} data-testid="plan-check-group-set-aside">
          <h3 className="text-name mb-1">
            {t('setAside.section')}
            <span className="text-muted-foreground ml-1.5 font-normal tabular-nums">{asideList.length}</span>
          </h3>
          <ul className="-mx-2.5 flex flex-col">{asideList.map(row)}</ul>
        </section>
      )}
      {earlier}
    </div>
  )
}

function NotChecked({ check }: { check: PlanCheckView }): JSX.Element | null {
  const t = useTranslations(planChecksCopy)
  const points = notCheckedPoints(check.points)
  const open = check.points.filter((point) => point.outcome === 'planned')
  if (check.status === 'planned') return null
  return (
    <section aria-labelledby="plan-check-not-checked" className="flex flex-col gap-2" data-testid="plan-check-not-checked">
      <SectionLabel as="h2" id="plan-check-not-checked">
        {t('view.notChecked')}
      </SectionLabel>
      {points.length === 0 && open.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('view.notCheckedEmpty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {points.map((point) => (
            <li key={point.id} className="flex flex-col">
              <span className="text-sm">{point.text}</span>
              <span className="text-meta text-muted-foreground">
                {[point.outcome === 'undecidable' ? t('view.groups.undecidable') : null, reasonText(point.reason, t)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
          {check.status === 'running' &&
            open.map((point) => (
              <li key={point.id} className="flex flex-col">
                <span className="text-sm">{point.text}</span>
                <span className="text-meta text-muted-foreground">{t('view.notCheckedOpen')}</span>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}

function Header({ check, onCancel, cancelling }: { check: PlanCheckView; onCancel: () => void; cancelling: boolean }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const [confirm, setConfirm] = useState(false)
  const percent = check.progress.total > 0 ? Math.round((check.progress.done / check.progress.total) * 100) : 0
  return (
    <header className="flex flex-col gap-3">
      <Link
        href={`/app/projects/${encodeURIComponent(check.projectId)}/files`}
        className="text-meta text-muted-foreground inline-flex items-center gap-1 self-start rounded-control hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        {t('view.back')}
      </Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2">
            <SectionLabel>{t('name')}</SectionLabel>
            <StatusChip status={check.status} />
          </div>
          <h1 className="text-page-title">{check.title}</h1>
          {check.purpose && <p className="text-muted-foreground text-sm">{check.purpose}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {check.conversationId && (
            <Button asChild variant="ghost" size="sm" className="gap-1.5" data-attr="plan-check-chat">
              <Link
                href={`/app/projects/${encodeURIComponent(check.projectId)}/chat?session=${encodeURIComponent(check.conversationId)}`}
              >
                <MessagesSquare className="size-4" aria-hidden />
                {t('view.chat')}
              </Link>
            </Button>
          )}
          {check.findings > 0 && (
            <Button asChild variant="secondary" size="sm" className="gap-1.5" data-attr="plan-check-cover-sheet">
              <a
                href={projectProtocolHref(check.projectId, { status: 'all-live', planCheckId: check.id }, 'pdf')}
                title={t('view.coverSheetHint')}
                data-testid="plan-check-cover-sheet"
              >
                <FileDown className="size-4" aria-hidden />
                {t('view.coverSheet')}
              </a>
            </Button>
          )}
          {check.status === 'running' && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(true)} data-testid="plan-check-cancel">
              {t('view.cancel')}
            </Button>
          )}
        </div>
      </div>
      {check.status !== 'planned' && check.progress.total > 0 && (
        <div className="flex flex-col gap-1.5">
          <Progress value={percent} aria-label={t('progressLabel')} aria-valuetext={t('progress', check.progress)} />
          <p className="text-meta text-muted-foreground tabular-nums" aria-live="polite" data-testid="plan-check-progress">
            {t('progress', check.progress)}
          </p>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('view.cancelConfirm')}
        confirmLabel={t('view.cancel')}
        cancelLabel={t('view.cancelKeep')}
        tone="warning"
        pending={cancelling}
        onConfirm={() => {
          setConfirm(false)
          onCancel()
        }}
      />
    </header>
  )
}

function LoadingState(): JSX.Element {
  const t = useTranslations(planChecksCopy)
  return (
    <div className="flex flex-col gap-4" role="status" aria-label={t('view.loading')}>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-1.5 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  )
}

/** At desk width the first compared plan opens beside the findings, in the review with its marks, once. */
function usePlanBeside(check: PlanCheckView | null, openPlace: OpenPlace, placeOpen: boolean): void {
  const mobile = useIsMobile()
  const opened = useRef(false)
  const first = check && check.status !== 'planned' ? (check.documents[0]?.documentId ?? null) : null
  useEffect(() => {
    if (opened.current || mobile || !first || placeOpen) return
    opened.current = true
    openPlace({ documentId: first })
  }, [first, mobile, placeOpen, openPlace])
}

export function PlanCheckPage({
  projectId,
  checkId,
  initial = null,
  client,
  openPlace,
  placeOpen = false,
}: {
  projectId: string
  checkId: string
  initial?: PlanCheckView | null
  client?: PlanCheckClient
  openPlace: OpenPlace
  placeOpen?: boolean
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const handle = usePlanCheck(projectId, checkId, { initial, client })
  const { load } = handle
  usePlanBeside(load.state === 'ready' ? load.check : null, openPlace, placeOpen)

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 md:px-8" data-testid="plan-check-page">
      {load.state === 'loading' && <LoadingState />}
      {load.state === 'error' && <LoadError title={t('view.error')} onRetry={handle.reload} />}
      {load.state === 'missing' && <EmptyState icon={CircleHelp} title={t('view.notFound')} />}
      {load.state === 'ready' && (
        <>
          <Header check={load.check} onCancel={() => void handle.cancel()} cancelling={handle.busy === 'cancel'} />
          {handle.errorKey && load.check.status !== 'planned' && (
            <p role="alert" className="text-error text-sm">
              {t(handle.errorKey)}
            </p>
          )}
          {load.check.status === 'cancelled' && (
            <Chip variant="muted" className="self-start" role="status">
              {t('view.cancelledNote')}
            </Chip>
          )}
          {load.check.summary && load.check.status === 'done' && (
            <section aria-labelledby="plan-check-summary" className="flex flex-col gap-1.5">
              <SectionLabel as="h2" id="plan-check-summary">
                {t('view.summary')}
              </SectionLabel>
              <p className="text-sm whitespace-pre-line">{load.check.summary}</p>
            </section>
          )}
          {load.check.status === 'planned' ? (
            <div className="bg-sheet rounded-surface shadow-sm p-6">
              <PlanCheckPlan
                check={load.check}
                busy={handle.busy}
                errorKey={handle.errorKey}
                onStart={() => void handle.start()}
                onDiscard={() => void handle.cancel()}
                onSave={handle.save}
              />
            </div>
          ) : (
            <>
              <section aria-labelledby="plan-check-findings" className="flex flex-col gap-3">
                <SectionLabel as="h2" id="plan-check-findings">
                  {t('view.findings')}
                </SectionLabel>
                <Findings check={load.check} onReload={handle.reload} openPlace={openPlace} />
              </section>
              <NotChecked check={load.check} />
            </>
          )}
        </>
      )}
    </main>
  )
}
