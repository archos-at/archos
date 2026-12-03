'use client'

import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CircleSlash,
  EyeOff,
  FileDown,
  FileText,
  Info,
  LoaderCircle,
  MessagesSquare,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Progress } from '@/components/ui/progress'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { setFindingAside, undoFindingSetAside, updateAnnotation } from '@/lib/annotations/client'
import type { SetAsideReason } from '@/lib/annotations/set-aside-wire'
import { projectProtocolHref } from '@/lib/annotations/project-types'
import type { PlanCheckClient } from '@/lib/plan-checks/client'
import type { CheckPointView, FindingGroup, FindingView, PlanCheckView } from '@/lib/plan-checks/wire'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { usePlanCheck } from '../hooks/use-plan-check'
import {
  checkResult,
  documentNameOf,
  findingSections,
  findingsSpanFiles,
  reasonText,
  setAsideFindings,
  uncheckedPoints,
  type CheckResult,
} from '../lib/findings'
import { PlanCheckPlan } from './plan-check-plan'
import { NotRaisedEarlier, SetAsideLine, SetAsidePicker } from './set-aside'
import { StatusChip } from './status-chip'

const GROUP_GLYPH = {
  deviation: CircleAlert,
  undecidable: CircleHelp,
  not_read: EyeOff,
  note: Info,
  met: CircleCheck,
} as const satisfies Record<FindingGroup, LucideIcon>

const PLACE_WIDTH = 96
const PLACE_HEIGHT = 64

type Decision = { kind: 'take' } | { kind: 'setAside'; reason: SetAsideReason; note: string | null } | { kind: 'undo' }

/** Opens a place of a plan in the review: beside the page at desk width, the files' review on a phone. */
export type OpenPlace = (target: { documentId: string; annotationId?: string }) => void

export interface FindingPicture {
  documentId: string
  name: string
  page: number
  region: FindingView['region']
  revisionId: string | null
  label: string
  width: number
  height: number
}

export type PlacePicture = (picture: FindingPicture) => ReactNode

function FindingPlace({
  check,
  finding,
  label,
  onOpen,
  picture,
}: {
  check: PlanCheckView
  finding: FindingView
  label: string
  onOpen: () => void
  picture?: PlacePicture
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const file = check.documents.find((document) => document.documentId === finding.documentId)
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      title={label}
      className="group/place relative h-16 w-24 shrink-0 cursor-pointer rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      data-attr="plan-check-finding-place"
      data-testid="plan-check-finding-place"
    >
      <span aria-hidden className="bg-sheet text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-control shadow-sm">
        <FileText className="size-4" />
        <span className="text-meta tabular-nums">{t('view.page', { page: finding.page })}</span>
      </span>
      {picture?.({
        documentId: finding.documentId,
        name: file?.name ?? '',
        page: finding.page,
        region: finding.region,
        revisionId: file && !file.isCurrentVersion ? file.versionId : null,
        label,
        width: PLACE_WIDTH,
        height: PLACE_HEIGHT,
      })}
    </button>
  )
}

function FindingState({ finding }: { finding: FindingView }): JSX.Element | null {
  const t = useTranslations(planChecksCopy)
  if (finding.setAside || finding.status === 'proposed') return null
  const [Glyph, word] =
    finding.status === 'resolved'
      ? [CircleCheck, t('view.statusResolved')]
      : finding.status === 'dismissed'
        ? [CircleSlash, t('view.statusDiscarded')]
        : [Check, t('view.statusTaken')]
  return (
    <span className="inline-flex items-center gap-1" data-testid="plan-check-finding-state">
      <Glyph className={cn('size-3.5', finding.status === 'resolved' && 'text-success')} aria-hidden />
      {word}
    </span>
  )
}

function FindingRow({
  check,
  finding,
  nameFile,
  onOpen,
  onDecide,
  deciding,
  picture,
}: {
  check: PlanCheckView
  finding: FindingView
  nameFile: boolean
  onOpen: (finding: FindingView) => void
  onDecide: (finding: FindingView, decision: Decision) => Promise<boolean>
  deciding: boolean
  picture?: PlacePicture
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const document = documentNameOf(check, finding.documentId)
  const live = finding.status === 'proposed' || finding.status === 'open'
  const [undoFailed, setUndoFailed] = useState(false)
  const undo = async () => setUndoFailed(!(await onDecide(finding, { kind: 'undo' })))
  const placeLabel = t('view.showOnPlan', { number: finding.number, document, page: finding.page })
  return (
    <li className={cn('flex items-start gap-3 py-3', ROW_HAIRLINE)} data-testid="plan-check-finding">
      <FindingPlace check={check} finding={finding} label={placeLabel} onOpen={() => onOpen(finding)} picture={picture} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <button
            type="button"
            className="min-w-0 cursor-pointer rounded-control text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => onOpen(finding)}
            data-attr="plan-check-finding-open"
            aria-label={t('view.findingLabel', { group: t(`view.groups.${finding.group}`), document, page: finding.page, text: finding.body })}
          >
            <p className={cn('text-sm text-pretty break-words', finding.setAside && 'text-muted-foreground')}>{finding.body}</p>
            <p className="text-meta text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5">
              {[nameFile ? document : null, t('view.page', { page: finding.page })].filter(Boolean).join(' · ')}
              {!finding.setAside && finding.status !== 'proposed' && <span aria-hidden>·</span>}
              <FindingState finding={finding} />
            </p>
          </button>
          {finding.setAside && (
            <SetAsideLine setAside={finding.setAside} number={finding.number} busy={deciding} onUndo={() => void undo()} failed={undoFailed} />
          )}
        </div>
        {live && (
          <span className="flex shrink-0 items-center gap-2 max-sm:[&>button[data-testid=finding-set-aside]:first-child]:-ml-3.5">
            {finding.status === 'proposed' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="gap-1.5"
                aria-disabled={deciding || undefined}
                aria-label={t('view.takeLabel', { number: finding.number })}
                onClick={() => {
                  if (!deciding) void onDecide(finding, { kind: 'take' })
                }}
                data-attr="plan-check-finding-take"
              >
                <Check className="size-3.5" aria-hidden />
                {t('view.take')}
              </Button>
            )}
            <SetAsidePicker number={finding.number} busy={deciding} onPick={(reason, note) => onDecide(finding, { kind: 'setAside', reason, note })} />
          </span>
        )}
      </div>
    </li>
  )
}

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

function GroupHeading({ group, label, count }: { group: FindingGroup | null; label: string; count: number }): JSX.Element {
  const Glyph = group ? GROUP_GLYPH[group] : CircleMinus
  return (
    <>
      <Glyph className="text-muted-foreground size-4 shrink-0" aria-hidden />
      {label}
      <span className="text-muted-foreground font-normal tabular-nums">{count}</span>
    </>
  )
}

function Findings({
  check,
  onReload,
  openPlace,
  picture,
}: {
  check: PlanCheckView
  onReload: () => Promise<void>
  openPlace: OpenPlace
  picture?: PlacePicture
}): JSX.Element | null {
  const t = useTranslations(planChecksCopy)
  const [deciding, setDeciding] = useState<string | null>(null)
  const sections = findingSections(check.findingList)
  const asideList = setAsideFindings(check.findingList)
  const nameFile = findingsSpanFiles(check.findingList)
  const open = (finding: FindingView) => openPlace({ documentId: finding.documentId, annotationId: finding.annotationId })
  const decide = async (finding: FindingView, decision: Decision): Promise<boolean> => {
    setDeciding(finding.annotationId)
    let done = true
    try {
      await decided(finding, decision)
    } catch {
      done = false
    } finally {
      await onReload()
      setDeciding(null)
    }
    return done
  }
  const list = (findings: FindingView[]) => (
    <ul className="flex flex-col [--row-text:108px]">
      {findings.map((finding) => (
        <FindingRow
          key={finding.annotationId}
          check={check}
          finding={finding}
          nameFile={nameFile}
          onOpen={open}
          onDecide={decide}
          deciding={deciding === finding.annotationId}
          picture={picture}
        />
      ))}
    </ul>
  )
  const earlier = <NotRaisedEarlier items={check.notRaised} documentName={(id) => documentNameOf(check, id)} />

  if (sections.length === 0 && asideList.length === 0) {
    if (check.status === 'running') {
      return (
        <section aria-labelledby="plan-check-findings" className="flex flex-col gap-2">
          <SectionLabel as="h2" id="plan-check-findings">
            {t('view.findings')}
          </SectionLabel>
          <p className="text-muted-foreground text-sm" data-testid="plan-check-findings-empty">
            {t('view.emptyRunning')}
          </p>
          {earlier}
        </section>
      )
    }
    return check.notRaised.length > 0 ? earlier : null
  }
  return (
    <section aria-labelledby="plan-check-findings" className="flex flex-col gap-6" data-testid="plan-check-findings">
      <SectionLabel as="h2" id="plan-check-findings" className="-mb-3">
        {t('view.findings')}
      </SectionLabel>
      {sections.map((section) => {
        const label = t(`view.groups.${section.group}`)
        return section.folded ? (
          <details key={section.group} className="group/fold" data-testid={`plan-check-group-${section.group}`}>
            <summary className="text-name flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11">
              <GroupHeading group={section.group} label={label} count={section.findings.length} />
              <ChevronDown className="text-muted-foreground size-4 transition-transform group-open/fold:rotate-180 motion-reduce:transition-none" aria-hidden />
            </summary>
            {list(section.findings)}
          </details>
        ) : (
          <section key={section.group} aria-label={label} data-testid={`plan-check-group-${section.group}`}>
            <h3 className="text-name flex items-center gap-2">
              <GroupHeading group={section.group} label={label} count={section.findings.length} />
            </h3>
            {list(section.findings)}
          </section>
        )
      })}
      {asideList.length > 0 && (
        <section aria-label={t('setAside.section')} data-testid="plan-check-group-set-aside">
          <h3 className="text-name flex items-center gap-2">
            <GroupHeading group={null} label={t('setAside.section')} count={asideList.length} />
          </h3>
          {list(asideList)}
        </section>
      )}
      {earlier}
    </section>
  )
}

function NotChecked({ check }: { check: PlanCheckView }): JSX.Element | null {
  const t = useTranslations(planChecksCopy)
  const points = uncheckedPoints(check)
  if (points.length === 0) return null
  return (
    <section aria-labelledby="plan-check-not-checked" className="flex flex-col gap-1" data-testid="plan-check-not-checked">
      <h2 id="plan-check-not-checked" className="text-name flex items-center gap-2">
        <CircleSlash className="text-muted-foreground size-4 shrink-0" aria-hidden />
        {t('view.notChecked')}
        <span className="text-muted-foreground font-normal tabular-nums">{points.length}</span>
      </h2>
      <ul className="flex flex-col [--row-text:24px]">
        {points.map((point) => (
          <li key={point.id} className={cn('flex flex-col py-2.5 pl-6', ROW_HAIRLINE)}>
            <span className="text-sm text-pretty">{point.text}</span>
            {point.reason && <span className="text-meta text-muted-foreground text-pretty">{reasonText(point.reason, t)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const POINT_GLYPH: Record<'checked' | 'now' | 'waiting' | 'notChecked', LucideIcon> = {
  checked: CircleCheck,
  now: LoaderCircle,
  waiting: CircleDashed,
  notChecked: CircleSlash,
}

function pointStateOf(point: CheckPointView, now: string | null): keyof typeof POINT_GLYPH {
  if (point.outcome === 'checked') return 'checked'
  if (point.outcome === 'planned') return point.id === now ? 'now' : 'waiting'
  return 'notChecked'
}

function Running({ check }: { check: PlanCheckView }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const percent = check.progress.total > 0 ? Math.round((check.progress.done / check.progress.total) * 100) : 0
  const now = check.points.find((point) => point.outcome === 'planned')?.id ?? null
  return (
    <section aria-labelledby="plan-check-running" className="bg-sheet rounded-surface flex flex-col gap-4 p-5 shadow-sm sm:p-6" data-testid="plan-check-running">
      <div className="flex flex-col gap-2.5">
        <h2 id="plan-check-running" className="text-name tabular-nums" aria-live="polite" data-testid="plan-check-progress">
          {t('view.checking', check.progress)}
        </h2>
        <Progress
          value={percent}
          aria-label={t('progressLabel')}
          aria-valuetext={t('progress', check.progress)}
          className="bg-desk h-1 rounded-full"
        />
      </div>
      <ol className="flex flex-col gap-2.5" aria-label={t('view.points')}>
        {check.points.map((point) => {
          const state = pointStateOf(point, now)
          const Glyph = POINT_GLYPH[state]
          return (
            <li key={point.id} className="flex items-start gap-2.5" data-state={state}>
              <Glyph
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  state === 'checked' ? 'text-success' : 'text-muted-foreground',
                  state === 'now' && 'animate-spin motion-reduce:animate-none'
                )}
                aria-hidden
              />
              <span className="flex min-w-0 flex-col">
                <span className={cn('text-sm text-pretty', state === 'waiting' && 'text-muted-foreground')}>{point.text}</span>
                <span className="text-meta text-muted-foreground">
                  {state === 'notChecked' && point.reason ? reasonText(point.reason, t) : t(`view.point.${state}`)}
                </span>
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Tile({ icon: Glyph, label, value, tone }: { icon: LucideIcon; label: string; value: string; tone: 'success' | 'warning' | 'muted' }): JSX.Element {
  return (
    <div className="border-hairline flex min-w-0 flex-col justify-between gap-1 border-l pl-3 first:border-l-0 first:pl-0 sm:pl-4">
      <dt className="text-meta text-muted-foreground flex items-start gap-1.5">
        <Glyph
          className={cn('mt-0.5 size-3.5 shrink-0', tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-muted-foreground')}
          aria-hidden
        />
        {label}
      </dt>
      <dd className="text-page-title tabular-nums">{value}</dd>
    </div>
  )
}

function CoverSheet({ check, primary }: { check: PlanCheckView; primary: boolean }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  return (
    <Button asChild variant={primary ? 'default' : 'secondary'} size={primary ? 'default' : 'sm'} className="gap-1.5" data-attr="plan-check-cover-sheet">
      <a
        href={projectProtocolHref(check.projectId, { status: 'all-live', planCheckId: check.id }, 'pdf')}
        title={t('view.coverSheetHint')}
        data-testid="plan-check-cover-sheet"
      >
        <FileDown className="size-4" aria-hidden />
        {primary ? t('view.coverSheetDownload') : t('view.coverSheet')}
      </a>
    </Button>
  )
}

function Result({ check, result }: { check: PlanCheckView; result: CheckResult }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const body = result.headline === 'cancelled' ? t('view.result.cancelledNote') : check.summary
  return (
    <section aria-labelledby="plan-check-result" className="bg-sheet rounded-surface flex flex-col gap-5 p-5 shadow-sm sm:p-6" data-testid="plan-check-result">
      <div className="flex flex-col gap-1.5">
        <h2 id="plan-check-result" className="text-section text-balance" data-headline={result.headline}>
          {result.headline === 'pending' ? t('view.result.pending', { count: result.pending }) : t(`view.result.${result.headline}`)}
        </h2>
        {body && <p className="text-sm text-pretty whitespace-pre-line">{body}</p>}
      </div>
      <dl className="grid grid-cols-3 gap-3" data-testid="plan-check-tiles">
        <Tile
          icon={CircleCheck}
          label={t('view.result.checked')}
          value={t('view.result.checkedValue', { done: result.checked, total: result.total })}
          tone={result.total > 0 && result.checked === result.total ? 'success' : 'muted'}
        />
        <Tile icon={CircleAlert} label={t('view.result.pendingTile')} value={String(result.pending)} tone={result.pending > 0 ? 'warning' : 'muted'} />
        <Tile icon={CircleSlash} label={t('view.result.notCheckedTile')} value={String(result.notChecked)} tone={result.notChecked > 0 ? 'warning' : 'muted'} />
      </dl>
      {check.findings > 0 && (
        <div className="border-hairline flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground text-sm text-pretty">{result.pending > 0 ? t('view.result.nextPending') : t('view.result.nextDone')}</p>
          <span className="shrink-0">
            <CoverSheet check={check} primary={result.pending === 0} />
          </span>
        </div>
      )}
    </section>
  )
}

function Header({ check, onCancel, cancelling }: { check: PlanCheckView; onCancel: () => void; cancelling: boolean }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const [confirm, setConfirm] = useState(false)
  const origin =
    check.status !== 'planned'
      ? null
      : check.startedByKind === 'agent'
        ? t('plan.proposedBy')
        : check.startedByName
          ? t('plan.createdBy', { name: check.startedByName })
          : null
  const meta = [check.purpose, origin].filter(Boolean).join(' · ')
  return (
    <header className="flex flex-col gap-4">
      <Link
        href={`/app/projects/${encodeURIComponent(check.projectId)}/files`}
        className="text-meta text-muted-foreground inline-flex items-center gap-1 self-start rounded-control outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        {t('view.back')}
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <SectionLabel>{t('name')}</SectionLabel>
            <StatusChip status={check.status} />
          </div>
          <h1 className="text-page-title text-balance break-words">{check.title}</h1>
          {meta && <p className="text-muted-foreground text-sm text-pretty">{meta}</p>}
        </div>
        {(check.conversationId || check.status === 'running') && (
          <div className="-ml-3 flex shrink-0 flex-wrap items-center gap-1 sm:ml-0">
            {check.conversationId && (
              <Button asChild variant="ghost" size="sm" className="gap-1.5" data-attr="plan-check-chat">
                <Link href={`/app/projects/${encodeURIComponent(check.projectId)}/chat?session=${encodeURIComponent(check.conversationId)}`}>
                  <MessagesSquare className="size-4" aria-hidden />
                  {t('view.chat')}
                </Link>
              </Button>
            )}
            {check.status === 'running' && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(true)} data-testid="plan-check-cancel">
                {t('view.cancel')}
              </Button>
            )}
          </div>
        )}
      </div>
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
    <div className="flex flex-col gap-8" role="status" aria-label={t('view.loading')} data-testid="plan-check-loading">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
      </div>
      <Skeleton className="rounded-surface h-44 w-full" />
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex gap-3">
            <Skeleton className="h-16 w-24 shrink-0" />
            <div className="flex flex-1 flex-col gap-2 pt-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          </div>
        ))}
      </div>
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
  placePicture,
}: {
  projectId: string
  checkId: string
  initial?: PlanCheckView | null
  client?: PlanCheckClient
  openPlace: OpenPlace
  placeOpen?: boolean
  placePicture?: PlacePicture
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
          {load.check.status === 'planned' ? (
            <div className="bg-sheet rounded-surface p-5 shadow-sm sm:p-6">
              <PlanCheckPlan
                check={load.check}
                busy={handle.busy}
                errorKey={handle.errorKey}
                onStart={() => void handle.start()}
                onDiscard={() => void handle.cancel()}
                onSave={handle.save}
                heading={false}
              />
            </div>
          ) : (
            <>
              {load.check.status === 'running' ? <Running check={load.check} /> : <Result check={load.check} result={checkResult(load.check)} />}
              <Findings check={load.check} onReload={handle.reload} openPlace={openPlace} picture={placePicture} />
              {load.check.status !== 'running' && <NotChecked check={load.check} />}
            </>
          )}
        </>
      )}
    </main>
  )
}
