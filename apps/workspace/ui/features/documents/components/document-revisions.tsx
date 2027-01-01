'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, History } from 'lucide-react'
import { toast } from 'sonner'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SectionLabel } from '@/components/ui/section-label'
import { InspectorGroup } from '@/components/ui/inspector-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatAbsoluteTime, formatDate } from '@/lib/format'
import { distinguishingTailLength } from '@/lib/text/middle-truncate'
import { cn } from '@/lib/utils'
import type { RevisionLinks, RevisionHistoryEntry } from '@/lib/documents/revision-links'
import type { DocumentLifecycleClient } from '@/lib/documents/lifecycle-client'
import { documentLifecycleClient, versionFileUrl } from '@/lib/documents/lifecycle-client'
import { documentTitle } from '@/lib/documents/display-name'
import type { DocumentVersionView } from '@/lib/documents/lifecycle-types'
import { readDocumentText } from '@/lib/documents/text-client'
import { documentReadFamily } from '@/lib/documents/document-status'
import type { FileItem } from '../file-types'
import { isPageFile } from '../document-kind'
import {
  newestVersion,
  useDocumentLifecycle,
  type DocumentLifecycleSummary,
} from '../hooks/use-document-lifecycle'
import {
  availableLifecycleGestures,
  canArchiveDocument,
  decidedOf,
  lifecycleNeedsReader,
  type DocumentLifecycleViewer,
} from '../lib/document-lifecycle'
import { useRevisionUndo } from '../hooks/use-revision-undo'
import { resolvePerson, revisionStanding, standingOfPage, type RevisionStanding } from '../lib/revision-standing'
import {
  buildRevisionTimeline,
  revisionTag,
  latestAct,
  numberOfVersion,
  ownNewestRow,
  versionActs,
  type RevisionTag,
  type HeadRow,
  type LinkedRow,
  type NewerRow,
  type TimelineRow,
  type VersionAct,
  type VersionRow,
} from '@/lib/documents/revision-timeline'
import { isIfcFilename } from '@/lib/bim/types'
import { requestRevisionLink } from '../lib/revision-request'
import { isModelRead } from '../lib/in-flight-wording'
import { changeCaptionFor, copiedFrom, keepTogether } from '../lib/revision-rail-copy'
import { rowChange, rowHasContent } from '../lib/revision-row-content'
import { DocumentArchiveAction } from './document-archive-action'
import { DocumentReviewControls, type DocumentReviewControlsProps } from './document-review-controls'
import { TextComparisonView, type TextComparison } from './revision-text-comparison'
import { DocumentVersionStateBadge } from './document-version-badge'
import { VersionOpenAction } from './version-open-action'
import { useRevisionCompare, type SourceLoader } from './revision-compare'
import { captureRevisionCompared } from './revision-compare/lib/compare-analytics'
import { compareKindOf, type CompareKind } from './revision-compare/lib/compare-kind'
import type { CompareFile } from './revision-compare/types'
import { SuggestionNotice } from './revision-notices'
import { RevisionHeader } from './revision-header'
import { RevisionTimelineRow, RowAction } from './revision-timeline-row'
import { MailOriginLine, useOpenMailOrigin } from './mail-thread/mail-origin-line'
import { mailThreadClient } from './mail-thread/client'

export interface DocumentRevisionsProps {
  file: FileItem
  projectId?: string
  canManage: boolean
  viewer?: DocumentLifecycleViewer
  names?: Readonly<Record<string, string>>
  client?: DocumentLifecycleClient
  compareSource?: SourceLoader
  onRevisionChanged?: (fileId: string, revision: RevisionLinks) => void
  onOpenDocument?: (fileId: string) => void
  onLifecycleChanged?: (summary: DocumentLifecycleSummary) => void
  openMarks?: DocumentReviewControlsProps['openMarks']
  /** The plan asks the agent's suggestion as a question of its own, so the section need not open for it. */
  askedOnPlan?: boolean
  className?: string
}

const NOTABLE_ROW_STATES: ReadonlySet<DocumentVersionView['state']> = new Set([
  'draft',
  'in_review',
  'changes_requested',
  'rejected',
  'discarded',
])

/** An office file's earlier version has no pages to lay over the current ones, only its text. */
const VERSION_KINDS_DRAWN: ReadonlySet<CompareKind> = new Set(['pdf', 'image'])

const hasArrived = ({ state }: Pick<DocumentVersionView, 'state'>): boolean => state === 'published' || state === 'superseded'

export function DocumentRevisions({
  file,
  projectId,
  canManage,
  viewer,
  names,
  client = documentLifecycleClient,
  compareSource,
  onRevisionChanged,
  onOpenDocument,
  onLifecycleChanged,
  openMarks,
  askedOnPlan = false,
  className,
}: DocumentRevisionsProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()

  const [facts, setFacts] = useState<RevisionLinks | null>(file.revision ?? null)
  const [busy, setBusy] = useState(false)
  const currentId = useRef(file.id)
  currentId.current = file.id
  useEffect(() => setFacts(file.revision ?? null), [file.id, file.revision])

  const { listing, loading, failed, pending, reviewers, act, restore } = useDocumentLifecycle({
    documentId: file.id,
    contentHash: file.contentHash,
    withReviewers: viewer !== undefined,
    client,
    onChanged: onLifecycleChanged,
  })

  const offerUndo = useRevisionUndo()

  const [textComparison, setTextComparison] = useState<TextComparison | null>(null)
  const openMailOrigin = useOpenMailOrigin(projectId ?? '', mailThreadClient)
  const rowsRef = useRef<readonly TimelineRow[]>([])

  const compareDocumentsAsText = useCallback(
    async (older: CompareFile, newer: CompareFile) => {
      const fileId = file.id
      const other = older.id === fileId ? newer.id : older.id
      const row = rowsRef.current.find(
        (candidate) =>
          (candidate.kind === 'linked' && candidate.entry.id === other) ||
          (candidate.kind === 'newer' && candidate.ref.id === other),
      )
      if (!row) return
      captureRevisionCompared('text', file.filename)
      const own = rowsRef.current.find((candidate) => candidate.kind === 'head' || (candidate.kind === 'version' && candidate.newest))
      const numberOf = (id: string) => (id === other ? row.number : (own?.number ?? 0))
      setTextComparison({ rowKey: row.key, status: 'loading' })
      try {
        const [from, to] = await Promise.all([readDocumentText(older.id), readDocumentText(newer.id)])
        if (currentId.current !== fileId) return
        setTextComparison({
          rowKey: row.key,
          status: 'done',
          from: { number: numberOf(older.id), content: from.text },
          to: { number: numberOf(newer.id), content: to.text },
          startsOnly: from.truncated || to.truncated,
        })
      } catch {
        if (currentId.current === fileId) setTextComparison({ rowKey: row.key, status: 'failed' })
      }
    },
    [file.id, file.filename],
  )
  const openTextCompare = useCallback(
    (older: CompareFile, newer: CompareFile) => void compareDocumentsAsText(older, newer),
    [compareDocumentsAsText],
  )
  const { openRevisionCompare, compareElement } = useRevisionCompare(compareSource, { onOpenTextCompare: openTextCompare })

  const supersededBy = facts?.supersededBy ?? null
  const suggestion = facts?.suggestion ?? null
  const changeSummary = facts?.changeSummary ?? null
  const history: readonly RevisionHistoryEntry[] =
    facts?.history ?? (facts?.supersedes ?? []).map((ref) => ({ ...ref, createdAt: null, changeSummary: null }))
  const directIds = new Set((facts?.supersedes ?? []).map((ref) => ref.id))

  const versions = listing?.versions ?? []
  const newest = newestVersion(versions)
  const lifecycle = listing?.lifecycle ?? 'active'

  const isPage = isPageFile(file)
  const settlesByItself = isPage && newest?.state === 'draft'
  const attention =
    (suggestion !== null && !askedOnPlan) ||
    supersededBy !== null ||
    (viewer !== undefined && listing !== null && !settlesByItself && lifecycleNeedsReader(newest, lifecycle, viewer))
  const [open, setOpen] = useState(attention)
  const openedForAttention = useRef(attention)
  useEffect(() => {
    if (!attention || openedForAttention.current) return
    openedForAttention.current = true
    setOpen(true)
  }, [attention])

  const decide = useCallback(
    async (olderId: string, linked: boolean) => {
      const fileId = file.id
      setBusy(true)
      try {
        const answer = await requestRevisionLink(fileId, olderId, linked)
        onRevisionChanged?.(fileId, answer.newer)
        onRevisionChanged?.(olderId, answer.older)
        if (currentId.current === fileId) setFacts(answer.newer)
        offerUndo(linked ? 'yes' : 'no', { answered: [{ newerId: fileId, olderId }] }, (revisions) => {
          for (const { id, revision } of revisions) {
            if (!revision) continue
            onRevisionChanged?.(id, revision)
            if (id === fileId && currentId.current === fileId) setFacts(revision)
          }
        })
      } catch {
        if (currentId.current === fileId) toast.error(t('preview.revision.saveError'))
      } finally {
        setBusy(false)
      }
    },
    [file.id, offerUndo, onRevisionChanged, t],
  )

  const compareText = useCallback(
    async (rowKey: string, from: DocumentVersionView, to: DocumentVersionView, numbers: { from: number; to: number }) => {
      const fileId = file.id
      captureRevisionCompared('text', file.filename)
      setTextComparison({ rowKey, status: 'loading' })
      try {
        const data = await client.diff(fileId, from.id, to.id)
        if (currentId.current === fileId) {
          setTextComparison({
            rowKey,
            status: 'done',
            from: { number: numbers.from, content: data.from.content },
            to: { number: numbers.to, content: data.to.content },
          })
        }
      } catch {
        if (currentId.current === fileId) setTextComparison({ rowKey, status: 'failed' })
      }
    },
    [client, file.id, file.filename],
  )

  if (viewer !== undefined && loading && listing === null) {
    return (
      <div className={cn('flex flex-col gap-2', className)} aria-hidden="true" data-testid="document-revisions-loading">
        <Skeleton className="mx-3 h-5 w-32" />
        <Skeleton className="h-16 w-full rounded-surface" />
      </div>
    )
  }

  const newestRead = isModelRead(file.inFlight) ? 'readable' : documentReadFamily(file.status)
  const rows = buildRevisionTimeline({
    versions,
    publishedVersionId: listing?.publishedVersionId ?? null,
    history,
    directIds,
    headAt: file.createdAt ?? null,
    newer: supersededBy,
    newestRead,
    predecessorStandsIn: file.authoredBy !== 'agent',
  })
  rowsRef.current = rows
  const standingOf = isPage ? standingOfPage : (standing: RevisionStanding) => standing
  const standing = standingOf(revisionStanding({
    rows,
    newest,
    lifecycle,
    reviewerUserIds: listing?.reviewerUserIds ?? [],
    viewer,
    newestRead,
  }))

  const listedNames = new Map((listing?.people ?? []).map((person) => [person.userId, person.name]))
  const assigneeNames = new Map(Object.entries(names ?? {}))
  const candidateNames = new Map(reviewers.map((person) => [person.userId, person.name]))
  const person = (userId: string | null) =>
    resolvePerson(userId, viewer?.userId, listedNames, assigneeNames, candidateNames)

  const madeAs = (versionNumber: number) => {
    if (isPage) return versionNumber > 1 ? 'pageEdited' : 'pageCreated'
    return file.authoredBy === 'agent' ? 'created' : 'uploaded'
  }
  const actLine = (act: VersionAct, { versionNumber }: DocumentVersionView): string => {
    const key = act.key === 'uploaded' ? madeAs(versionNumber) : act.key
    const who = person(act.actor)
    const time = formatAbsoluteTime(act.when, locale)
    if (act.key === 'copied') return `${copiedFrom(who, t)} · ${keepTogether(time)}`
    const name =
      who.kind === 'you' ? t('preview.revision.rail.byYou') : who.kind === 'name' ? who.name : t('preview.revision.rail.bySomeone')
    return t('preview.revision.rail.act', {
      act: t(`lifecycle.versions.${key}`),
      name: keepTogether(`${name} · ${time}`),
    })
  }
  const uploadedOn = (when: string | null): string[] =>
    when
      ? [t('preview.revision.rail.actAnonymous', { act: t('lifecycle.versions.uploaded'), date: formatDate(when, locale) })]
      : []

  const tagText = (tag: RevisionTag | null): string | null =>
    tag === null ? null : tag.kind === 'index' ? tag.text : t('preview.revision.rail.dateTag', { date: tag.text })
  const numberLabel = (number: number) => t('preview.revision.rail.number', { number })
  const ownTag = tagText(revisionTag(file.filename, file.revisionFacts))

  const changeCaption = changeCaptionFor(changeSummary, rows, t)
  const firstChangeKey = rows.find((row) => rowChange(row, changeSummary) !== null)?.key ?? null

  const showTimeline = rows.length > 1 || rows.some((row) => rowHasContent(row, changeSummary !== null))
  const decisions = viewer !== undefined && listing !== null ? availableLifecycleGestures(newest, lifecycle, viewer).filter((gesture) => gesture !== 'archive') : []
  const offersApprove = decisions.includes('approve')

  const own = ownNewestRow(rows)
  const before = own && !supersededBy && !file.mailThread && !isIfcFilename(file.filename) ? (rows[rows.indexOf(own) + 1] ?? null) : null
  const compareWithBefore = own && before ? comparisonOf(own, before) : null

  function comparisonOf(newer: VersionRow | HeadRow, older: TimelineRow): (() => void) | null {
    if (older.kind === 'linked') return () => openRevisionCompare({ id: older.entry.id, filename: older.entry.filename }, { id: file.id, filename: file.filename })
    if (older.kind !== 'version' || newer.kind !== 'version') return null
    if ([older, newer].some(({ version }) => version.bytesReadable === false)) return null
    const side = ({ version, number }: VersionRow): CompareFile => ({ id: file.id, filename: file.filename, versionId: version.id, label: numberLabel(number) })
    const drawn = VERSION_KINDS_DRAWN.has(compareKindOf(file.filename)) && [older, newer].every(({ version }) => hasArrived(version))
    if (drawn) return () => openRevisionCompare(side(older), side(newer))
    return () => {
      setOpen(true)
      void compareText(newer.key, older.version, newer.version, { from: older.number, to: newer.number })
    }
  }

  const textComparisonRow = (row: TimelineRow) =>
    textComparison?.rowKey === row.key ? <TextComparisonView comparison={textComparison} /> : null

  const renderVersionRow = (row: VersionRow, index: number): JSX.Element => {
    const { version } = row
    const everArrived = hasArrived(version)
    const openable = version.bytesReadable !== false
    const acts = row.newest && versionActs(version).length > 0 ? versionActs(version) : [latestAct(version)]
    const predecessorNumber = row.predecessor ? numberOfVersion(rows, row.predecessor.id) : null
    const menu: ActionMenuEntry[] = []
    if (!row.current && everArrived && openable) {
      menu.push({
        type: 'item',
        id: 'download',
        label: t('preview.revision.versions.download'),
        href: versionFileUrl(file.id, version.id, { download: true }),
        download: true,
        testId: 'revision-version-download',
        attr: 'document-version-download',
      })
    }
    if (!isIfcFilename(file.filename) && row.predecessor && predecessorNumber !== null && openable && row.predecessor.bytesReadable !== false) {
      const predecessor = row.predecessor
      menu.push({
        type: 'item',
        id: 'compare-text',
        label: t('preview.revision.versions.compareText', { number: predecessorNumber }),
        disabled: textComparison?.rowKey === row.key && textComparison.status === 'loading',
        onSelect: () => void compareText(row.key, predecessor, version, { from: predecessorNumber, to: row.number }),
        testId: 'document-version-compare',
        attr: 'revision-text-compare',
      })
    }
    if (canManage && !row.current && !version.copiedAt && (version.state === 'published' || version.state === 'superseded')) {
      menu.push({
        type: 'item',
        id: 'restore',
        label: t('lifecycle.actions.restore'),
        onSelect: () => void restore(version.id),
        testId: 'revision-version-restore',
        attr: 'document-version-restore',
      })
    }
    const change = rowChange(row, changeSummary)
    return (
      <RevisionTimelineRow
        key={row.key}
        label={numberLabel(row.number)}
        tag={row.newest && !version.copiedAt ? ownTag : null}
        marker={row.current ? t('preview.revision.current') : null}
        badge={
          !row.newest && NOTABLE_ROW_STATES.has(version.state) ? (
            <DocumentVersionStateBadge
              subject={file.modelCopy ? { modelCopy: file.modelCopy, decided: decidedOf(version.state) } : { modelCopy: null, versionState: version.state }}
              always
              className="bg-background"
            />
          ) : null
        }
        newest={index === 0}
        acts={acts.map((act) => actLine(act, version))}
        comment={version.reviewComment}
        changeCaption={change ? changeCaption : null}
        change={change}
        changeHint={row.key === firstChangeKey ? t('preview.revision.changeHint') : null}
        changeTestId="revision-change"
        last={index === rows.length - 1}
        dataset={{ kind: 'version', version: String(version.versionNumber), state: version.state, number: String(row.number) }}
        action={
          row.current || !openable ? null : (
            <VersionOpenAction
              file={file}
              versionId={version.id}
              hasFile={everArrived}
              label={t('preview.revision.versions.open')}
              name={numberLabel(row.number)}
              origin={actLine(latestAct(version), version)}
            />
          )
        }
        menu={menu}
        menuLabel={t('preview.revision.rail.rowMenu', { number: row.number })}
      >
        {version.mailOrigins && version.mailOrigins.length > 0 && (
          <MailOriginLine origins={version.mailOrigins} onOpen={projectId ? openMailOrigin : undefined} />
        )}
        {textComparisonRow(row)}
      </RevisionTimelineRow>
    )
  }

  const renderHeadRow = (row: HeadRow, index: number): JSX.Element => (
    <RevisionTimelineRow
      key={row.key}
      label={numberLabel(row.number)}
      tag={ownTag}
      marker={row.current ? t('preview.revision.current') : null}
      newest={index === 0}
      acts={uploadedOn(row.at)}
      changeCaption={changeSummary ? changeCaption : null}
      change={changeSummary?.text ?? null}
      changeHint={row.key === firstChangeKey ? t('preview.revision.changeHint') : null}
      changeTestId="revision-change"
      last={index === rows.length - 1}
      dataset={{ kind: 'head', number: String(row.number) }}
    />
  )

  const compareEntry = (older: { id: string; filename: string }, newer: { id: string; filename: string }): ActionMenuEntry => ({
    type: 'item',
    id: 'compare',
    label: t('preview.revision.compare'),
    onSelect: () => openRevisionCompare(older, newer),
    testId: 'revision-compare',
    attr: 'revision-compare-open',
  })

  const openAction = (documentId: string) =>
    onOpenDocument ? (
      <RowAction onClick={() => onOpenDocument(documentId)} data-testid="revision-open">
        {t('preview.revision.open')}
      </RowAction>
    ) : null

  const renderLinkedRow = (row: LinkedRow, index: number): JSX.Element => {
    const { entry } = row
    const menu: ActionMenuEntry[] = row === before ? [] : [compareEntry({ id: entry.id, filename: entry.filename }, { id: file.id, filename: file.filename })]
    if (canManage && row.direct) {
      menu.push({
        type: 'item',
        id: 'unlink',
        label: t('preview.revision.unlink'),
        disabled: busy,
        onSelect: () => void decide(entry.id, false),
        testId: 'revision-unlink',
      })
    }
    return (
      <RevisionTimelineRow
        key={row.key}
        label={numberLabel(row.number)}
        tag={tagText(revisionTag(entry.filename))}
        newest={index === 0}
        filename={entry.filename}
        filenameTail={distinguishingTailLength(entry.filename, file.filename)}
        acts={uploadedOn(entry.createdAt)}
        change={entry.changeSummary}
        changeHint={row.key === firstChangeKey ? t('preview.revision.changeHint') : null}
        last={index === rows.length - 1}
        dataset={{ kind: 'linked', id: entry.id, number: String(row.number) }}
        action={openAction(entry.id)}
        menu={menu}
        menuLabel={t('preview.revision.rail.rowMenu', { number: row.number })}
      >
        {textComparisonRow(row)}
      </RevisionTimelineRow>
    )
  }

  const renderNewerRow = (row: NewerRow, index: number): JSX.Element => (
    <RevisionTimelineRow
      key={row.key}
      label={numberLabel(row.number)}
      tag={tagText(revisionTag(row.ref.filename))}
      marker={t('preview.revision.current')}
      newest={index === 0}
      filename={row.ref.filename}
      filenameTail={distinguishingTailLength(row.ref.filename, file.filename)}
      last={index === rows.length - 1}
      dataset={{ kind: 'newer', id: row.ref.id, number: String(row.number) }}
      action={openAction(row.ref.id)}
      menu={[compareEntry({ id: file.id, filename: file.filename }, { id: row.ref.id, filename: row.ref.filename })]}
      menuLabel={t('preview.revision.rail.rowMenu', { number: row.number })}
    >
      {textComparisonRow(row)}
    </RevisionTimelineRow>
  )

  const renderRow = (row: TimelineRow, index: number): JSX.Element => {
    if (row.kind === 'version') return renderVersionRow(row, index)
    if (row.kind === 'head') return renderHeadRow(row, index)
    if (row.kind === 'newer') return renderNewerRow(row, index)
    return renderLinkedRow(row, index)
  }

  const headerAct = !showTimeline && newest ? actLine(latestAct(newest), newest) : null

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn('arrives flex flex-col gap-2', className)}
      data-testid="document-revisions"
      data-attention={attention || undefined}
      asChild
    >
      <section aria-label={t('lifecycle.title')}>
        {/* The heading IS the trigger: a disclosure whose label is not the thing
            you press has a second target for the same job. */}
        {/* The same header line as every other section of the rail
            (`InspectorSection`): inset to the groups' content edge.
            `[text-transform:inherit]` because the preflight resets a button's
            case, so the trigger follows whatever case the eyebrow sets rather
            than drifting from the other section heads. */}
        <SectionLabel as="h3" className="px-3">
          <CollapsibleTrigger asChild>
            <button data-attr="document-revisions-toggle"
              type="button"
              className="touch-target duration-snap hover:text-foreground focus-visible:ring-ring flex min-h-5 w-full items-center gap-1.5 text-left tracking-[inherit] transition-colors ease-out [text-transform:inherit] focus-visible:ring-2 focus-visible:ring-offset-1 motion-reduce:transition-none"
              data-testid="document-revisions-toggle"
            >
              <History className="size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{t('lifecycle.title')}</span>
              <span className="flex-1" />
              <ChevronDown
                aria-hidden
                className={cn(
                  'duration-quick size-3.5 shrink-0 transition-transform ease-out motion-reduce:transition-none',
                  open && 'rotate-180',
                )}
              />
            </button>
          </CollapsibleTrigger>
        </SectionLabel>

        {/* ONE region, divided by what each part asks: where the document
            stands, the decision, the agent's suggestion, the history, and the
            one-way door. Attention is the group's stronger edge and the
            decision's own primary button. */}
        <InspectorGroup
          className={cn(
            '[&>*+*]:border-border/60 [&>*+*]:border-t',
            attention && 'border-foreground/20 shadow-xs',
          )}
        >
        {/* Outside the content, on purpose: this is what the section says when
            it is shut, and it is the reason somebody opens it. */}
        <div className="p-3">
          <RevisionHeader standing={standing} modelCopy={file.modelCopy ?? null} person={person} headerAct={headerAct} action={
            compareWithBefore && before && (
              <RowAction onClick={compareWithBefore} aria-label={t('preview.revision.compareWith', { number: before.number })} title={t('preview.revision.compareWith', { number: before.number })} data-testid="revision-compare-previous" data-attr="revision-compare-open">
                {t('preview.revision.compare')}
              </RowAction>
            )
          } />
        </div>

        {/* `empty:hidden`: open with nothing to say (no viewer, no suggestion,
            a lone Fassung) it would still take the group's hairline above it
            and draw a second rule along the group's foot. */}
        <CollapsibleContent className="[&>*+*]:border-border/60 [&>*+*]:border-t empty:hidden">
          {viewer !== undefined && newest !== null && (decisions.length > 0 || newest.behind) && (
            <div className="space-y-1.5 p-3">
              <DocumentReviewControls
                version={newest}
                lifecycle={lifecycle}
                viewer={viewer}
                pending={pending}
                onAct={act}
                reviewers={reviewers}
                revisionNumber={standing.number ?? undefined}
                openMarks={openMarks}
                actingName={viewer.userId ? (assigneeNames.get(viewer.userId) ?? listedNames.get(viewer.userId) ?? null) : null}
              />
              {newest.behind && (
                <p className="text-muted-foreground text-[11px] leading-snug" data-testid="revision-draft-behind">
                  {newest.behind.baseVersionNumber === null
                    ? t('lifecycle.meaning.behindUnknown', { current: newest.behind.currentVersionNumber })
                    : t('lifecycle.meaning.behind', {
                        base: newest.behind.baseVersionNumber,
                        current: newest.behind.currentVersionNumber,
                      })}
                </p>
              )}
              {offersApprove && (
                <p className="text-muted-foreground text-[11px] leading-snug" data-testid="revision-approve-explain">
                  {t('preview.revision.rail.approveExplain')}
                </p>
              )}
            </div>
          )}

          {suggestion && (
            <div className="p-3">
            <SuggestionNotice
              suggestion={suggestion}
              canManage={canManage}
              busy={busy}
              onDecide={(id, linked) => void decide(id, linked)}
            />
            </div>
          )}

          {failed && listing === null && (
            <p className="text-muted-foreground p-3 text-xs" data-testid="document-lifecycle-failed">
              {t('lifecycle.errors.loadFailed')}
            </p>
          )}

          {showTimeline && (
            <ol className="flex flex-col p-3" data-testid="revision-timeline" aria-label={t('preview.revision.timeline')}>
              {rows.map(renderRow)}
            </ol>
          )}

          {/* Last, and quiet: the item-level one-way door. One line here; its
              confirm says everything it does before it does it. */}
          {viewer !== undefined && listing !== null && canArchiveDocument(listing.lifecycle, viewer) && (
            <div className="px-3 py-1.5">
            <DocumentArchiveAction
              filename={isPage ? documentTitle(file) : file.filename}
              isPage={isPage}
              pending={pending === 'archive'}
              onArchive={() => void act('archive')}
            />
            </div>
          )}
        </CollapsibleContent>
        </InspectorGroup>
        {compareElement}
      </section>
    </Collapsible>
  )
}
