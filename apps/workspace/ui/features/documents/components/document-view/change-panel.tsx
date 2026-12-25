'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { onceStill } from '@/components/motion/once-still'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import { cn } from '@/lib/utils'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { askedBy, foundNoChange, POINTS_HELP, unassessed, unlistedOn, type ChangePage } from '../../lib/revision-change-list'
import { AlignByPointsDialog } from '../review/revision-changes/align-by-points-dialog'
import { useReasonWords } from '../review/revision-changes/reason-words'
import { openPageSource } from '../revision-compare/lib/page-source'
import type { SourceLoader } from '../revision-compare/types'
import { ChangeCard, type ChangeAsk } from './change-card'
import { useHeldSources } from './held-sources'
import { FileNameIndexNote } from '@/features/documents/file-name-index-note'
import { indexCodeOf } from '../file-list-columns'
import { useComparedNames, useComparedWords } from './revision-names'
import type { PlanChanges } from './use-plan-changes'
import { DocumentSidePanel } from '@/components/ui/document-frame'

/** Every change the newest Fassung made, page by page, in words; pressing one goes to it on the plan and opens its card. */
export function ChangePanel({
  changes,
  review,
  file,
  projectId,
  ask,
  side,
  onAnnotate,
  loadSource = openPageSource,
}: {
  changes: PlanChanges
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges' | 'annotations' | 'update' | 'canAnnotate' | 'draft'>
  file: FileItem
  projectId: string | null
  ask: ChangeAsk
  side: boolean
  onAnnotate: (change: ChangeView) => void
  loadSource?: SourceLoader
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const tf = useTranslations(filesCopy)
  const names = useComparedNames({ file, review, changes })
  const heldSources = useHeldSources(loadSource, changes.open)
  const panelRef = useRef<HTMLElement | null>(null)
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (changes.open) panelRef.current?.focus({ preventScroll: true })
    else setStatus('')
  }, [changes.open])
  const undone = useCallback(
    (count: number) => {
      panelRef.current?.focus({ preventScroll: true })
      setStatus(t('list.undone', { count }))
    },
    [t]
  )
  if (!changes.open) return null
  const { summary, pages } = changes
  const count = summary.state === 'compared' && summary.changes > 0 ? t('chip.changes', { count: summary.changes }) : null
  const heading = [names.newer, count].filter(Boolean).join(' · ') || t('list.titlePlain')
  const sub = names.older ? t('list.comparedWith', { name: names.older }) : t('list.comparedWithPlain')
  const answers = review.revisionChanges.changes?.answers ?? []
  return (
    <DocumentSidePanel
      panelRef={panelRef}
      id={`document-changes-${file.id}`}
      side={side}
      label={heading}
      heading={heading}
      sub={summary.state === 'compared' || summary.state === 'pending' ? sub : undefined}
      onClose={changes.dismiss}
      closeLabel={t('list.close')}
      testId="document-changes"
    >
      <div className="flex flex-col gap-4" aria-live="polite">
        <FileNameIndexNote inName={file.revisionFacts?.fileNameSaysIndex} titleBlock={indexCodeOf(file)} />
        {summary.state === 'pending' && (
          <p className="text-muted-foreground text-sm">
            {names.older ? t('list.pending', { name: names.older }) : t('list.pendingPlain')}
          </p>
        )}
        {summary.state === 'reading' && <p className="text-muted-foreground text-sm">{t('list.reading')}</p>}
        {summary.state === 'scan' && (
          <p className="text-muted-foreground text-sm">
            {names.newer ? t('list.scan', { name: names.newer }) : t('list.scanPlain')}
          </p>
        )}
        {summary.state === 'notCompared' && pages.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {names.older ? t('list.notYet', { name: names.older }) : t('list.notYetPlain')}
          </p>
        )}
        {foundNoChange(summary) && (
          <p className="text-muted-foreground text-sm" data-testid="change-list-none">
            {summary.declared.before && summary.declared.after && summary.declared.before !== summary.declared.after
              ? t('list.titleBlockOnly', { before: summary.declared.before, after: summary.declared.after })
              : names.older
                ? t('list.none', { name: names.older })
                : t('list.nonePlain')}
          </p>
        )}
        {summary.state === 'compared' && summary.changes === 0 && !summary.everythingCompared && (
          <p className="text-muted-foreground text-sm" data-testid="change-list-none-partial">
            {t('list.nonePartial')}
          </p>
        )}
        {review.revisionChanges.changes?.pagesCut && <p className="text-muted-foreground text-xs">{t('list.pagesCut')}</p>}
        {summary.state === 'compared' && pages.some((page) => page.comparison.notCompared.length > 0) && (
          <p className="text-muted-foreground text-xs">{tf('review.revisionChanges.tip.notCompared')}</p>
        )}
        {(summary.state === 'compared' || summary.state === 'notCompared') &&
          (summary.broke || pages.length === 0) &&
          review.canAnnotate && <CompareAgain compareAgain={review.revisionChanges.compareAgain} />}
        {summary.state !== 'scan' &&
          pages.map((page) => (
            <PageSection
              key={page.page}
              page={page}
              changes={changes}
              review={review}
              answers={answers}
              file={file}
              projectId={projectId}
              ask={ask}
              names={names}
              lone={pages.length === 1}
              onAnnotate={onAnnotate}
              onResolved={(number) => setStatus(t('card.resolved', { number }))}
              loadSource={heldSources}
            />
          ))}
        <CarriedFoot changes={changes} older={names.older} onUndone={undone} />
        <p role="status" className="text-muted-foreground text-xs empty:hidden" data-testid="change-list-status">
          {status}
        </p>
      </div>
    </DocumentSidePanel>
  )
}

function PageSection({
  page,
  changes,
  review,
  answers,
  file,
  projectId,
  ask,
  names,
  lone,
  onAnnotate,
  onResolved,
  loadSource,
}: {
  page: ChangePage
  changes: PlanChanges
  review: Pick<DocumentReview, 'revisionChanges' | 'annotations' | 'update' | 'canAnnotate' | 'draft'>
  answers: Answers
  file: FileItem
  projectId: string | null
  ask: ChangeAsk
  names: { newer: string | null; older: string | null }
  lone: boolean
  onAnnotate: (change: ChangeView) => void
  onResolved: (number: number) => void
  loadSource: SourceLoader
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  if (page.word === 'pending') return null
  if (page.word !== 'aligned') return <PageNote page={page} review={review} file={file} />
  if (page.changes.length === 0 && unlistedOn(page) === 0) return null
  return (
    <section className="flex flex-col gap-1" data-testid="change-list-page" data-page={page.page}>
      {!lone && <h4 className="text-muted-foreground text-xs font-medium">{t('list.page', { page: page.page })}</h4>}
      <ul className="flex flex-col">
        {page.changes.map((change) => (
          <ChangeRow
            key={change.id}
            change={change}
            opened={changes.selected?.id === change.id}
            onPress={(opened) => (opened ? changes.stepBack() : changes.select(change.id, 'list'))}
          >
            {(focusRow) => (
              <ChangeCard
                change={change}
                comparison={page.comparison}
                file={file}
                names={names}
                asked={askedBy(change, answers, review.annotations)}
                review={review}
                projectId={projectId}
                ask={ask}
                onAnnotate={onAnnotate}
                onResolved={(number) => {
                  focusRow()
                  onResolved(number)
                }}
                loadSource={loadSource}
              />
            )}
          </ChangeRow>
        ))}
      </ul>
      {unlistedOn(page) > 0 && (
        <p className="text-muted-foreground text-xs">{t('list.leftOut', { count: unlistedOn(page), page: page.page })}</p>
      )}
    </section>
  )
}

function CompareAgain({ compareAgain }: { compareAgain: () => Promise<void> }): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const ask = async () => {
    setState('busy')
    await compareAgain().then(
      () => setState('idle'),
      () => setState('failed')
    )
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button type="button" variant="secondary" size="sm" disabled={state === 'busy'} onClick={() => void ask()} data-attr="document-change-compare-again">
        {t('list.again')}
      </Button>
      <Arrival>
        {state === 'failed' && (
          <p role="alert" className="text-feedback-danger text-xs">
            {t('list.againFailed')}
          </p>
        )}
      </Arrival>
    </div>
  )
}

type Answers = NonNullable<DocumentReview['revisionChanges']['changes']>['answers']

function ChangeRow({
  change,
  opened,
  onPress,
  children,
}: {
  change: ChangeView
  opened: boolean
  onPress: (opened: boolean) => void
  children: (focusRow: () => void) => JSX.Element
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const rowRef = useRef<HTMLLIElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const row = rowRef.current
    if (!opened || !row) return
    return onceStill(row.parentElement ?? row, () => row.scrollIntoView({ block: 'nearest' }))
  }, [opened])
  return (
    <Collapsible asChild open={opened}>
      <li
        ref={rowRef}
        data-opened={opened || undefined}
        className="border-base border-b last:border-b-0 [&:has(+li[data-opened])]:border-b-transparent"
      >
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={opened}
          onClick={() => onPress(opened)}
          data-testid="change-list-row"
          data-attr="document-change-row"
          className={cn(
            'hover:bg-desk focus-visible:ring-ring/60 rounded-control -mx-2 flex w-[calc(100%+1rem)] items-baseline gap-2 px-2 py-2 text-left text-sm focus-visible:ring-2 pointer-coarse:min-h-11',
            opened && 'bg-desk'
          )}
        >
          <span aria-hidden className="text-muted-foreground shrink-0" data-testid="change-list-triangle">
            {t('mark.short')}
          </span>
          <span className="min-w-0 flex-1">
            <span className="text-foreground block">{change.words}</span>
            {unassessed(change) && (
              <span className="text-muted-foreground block text-xs" data-testid="change-list-by-rule">
                {t('list.fromDrawing')}
              </span>
            )}
          </span>
          {change.guard === 'fire_rating' && (
            <span className="text-feedback-danger shrink-0 text-xs font-medium">{t('list.fireRating')}</span>
          )}
          <ChevronRight
            aria-hidden
            className={cn(
              'text-muted-foreground size-4 shrink-0 self-center transition-transform duration-quick ease-out motion-reduce:transition-none',
              opened && 'rotate-90'
            )}
          />
        </button>
        <CollapsibleContent>{children(() => buttonRef.current?.focus({ preventScroll: true }))}</CollapsibleContent>
      </li>
    </Collapsible>
  )
}

function PageNote({
  page,
  review,
  file,
}: {
  page: ChangePage
  review: Pick<DocumentReview, 'revisionChanges'>
  file: FileItem
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const tf = useTranslations(filesCopy)
  const revision = review.revisionChanges.changes?.revision ?? null
  const reasonWords = useReasonWords(revision)
  const [aligning, setAligning] = useState(false)
  const { comparison } = page
  const title =
    page.word === 'redrawn'
      ? t('list.redrawn', { page: page.page })
      : page.word === 'new_sheet'
        ? t('list.newSheet', { page: page.page })
        : t('list.failed', { page: page.page })
  const pointsHelp = page.word === 'failed' && comparison.reasons.some((reason) => POINTS_HELP.has(reason.reason))
  return (
    <section className="flex flex-col gap-1" data-testid="change-list-page" data-page={page.page} data-word={page.word}>
      <h4 className="text-foreground text-sm">{title}</h4>
      {comparison.reasons.length > 0 && (
        <p className="text-muted-foreground text-xs">{comparison.reasons.map(reasonWords).join(' ')}</p>
      )}
      {pointsHelp && (
        <>
          <div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAligning(true)}
              data-attr="document-change-align-open"
            >
              {tf('review.revisionChanges.failed.align')}
            </Button>
          </div>
          <AlignByPointsDialog
            open={aligning}
            onOpenChange={setAligning}
            page={page.page}
            older={{
              id: comparison.olderDocumentId,
              versionId: comparison.olderVersionId,
              filename: file.filename,
              number: revision?.olderNumber ?? null,
            }}
            newer={{ id: file.id, filename: file.filename, number: revision?.number ?? null }}
            onAlign={review.revisionChanges.align}
          />
        </>
      )}
    </section>
  )
}

function CarriedFoot({
  changes,
  older,
  onUndone,
}: {
  changes: PlanChanges
  older: string | null
  onUndone: (count: number) => void
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const count = changes.carried.length
  if (count === 0) return null
  const unsure = changes.carried.filter((mark) => mark.carryPlace === 'unchecked' || mark.carryPlace === 'sheet_gone')
  const undo = async () => {
    setState('busy')
    const all = await changes.undoCarries(changes.carried)
    setState(all ? 'idle' : 'failed')
    if (all) onUndone(count)
  }
  return (
    <footer className="border-base flex flex-col gap-1.5 border-t pt-3" data-testid="change-list-carried">
      <div className="flex items-center gap-2">
        <p className="text-foreground min-w-0 flex-1 text-sm">
          {older ? t('list.carried', { count, name: older }) : t('list.carriedPlain', { count })}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={state === 'busy'}
          onClick={() => void undo()}
          data-attr="document-change-undo-carry"
        >
          {t('list.undo')}
        </Button>
      </div>
      {unsure.length > 0 && (
        <ul className="text-muted-foreground flex flex-col gap-0.5 text-xs" data-testid="change-list-carried-places">
          {unsure.map((mark) => (
            <li key={mark.id}>
              {t('place.row', {
                number: mark.number,
                place: mark.carryPlace === 'sheet_gone' ? t('place.sheetGone') : t('place.unchecked'),
              })}
            </li>
          ))}
        </ul>
      )}
      <Arrival>
        {state === 'failed' && (
          <p role="alert" className="text-feedback-danger text-xs">
            {t('list.undoFailed')}
          </p>
        )}
      </Arrival>
    </footer>
  )
}

/** The way to the change list from Details: one row in the chip's own words, the whole row pressed. */
export function ChangesRow({
  changes,
  file,
  review,
  className,
}: {
  changes: Pick<PlanChanges, 'summary' | 'openList' | 'pages'>
  file: Pick<FileItem, 'id' | 'revisionFacts'>
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges'>
  className?: string
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const names = useComparedNames({ file, review, changes })
  const comparedWords = useComparedWords()
  const { summary } = changes
  if (summary.state === 'none') return null
  const words = comparedWords(summary, names.older)
  return (
    <button
      type="button"
      title={t('chip.openList')}
      onClick={() => changes.openList('details')}
      data-testid="document-changes-row"
      data-attr="document-changes-row-open"
      className={cn(
        'hover:bg-desk focus-visible:ring-ring/60 flex w-full items-center gap-2 border-b px-3.5 py-2 text-left focus-visible:ring-2 pointer-coarse:min-h-11 @md:px-5',
        className
      )}
    >
      <span aria-hidden className="text-muted-foreground shrink-0 text-sm">
        {t('mark.short')}
      </span>
      <span className="text-foreground min-w-0 flex-1 text-sm">{[names.newer, words].filter(Boolean).join(' · ')}</span>
      <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
    </button>
  )
}
