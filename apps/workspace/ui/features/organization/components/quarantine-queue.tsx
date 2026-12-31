'use client'

import { type FC, useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react'
import Link from 'next/link'
import { Eye, FileWarning, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { PresentRows } from '@/components/motion/presence-list'
import { ApiRequestError } from '@/adapters/api/api-error'
import { listProjects } from '@/adapters/api/projects-client'
import {
  decideQuarantinedDocuments,
  listQuarantineQueue,
  releaseQuarantinedDocument,
  type QuarantineQueueItem,
} from '@/adapters/api/upload-screening-client'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemList,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { QuarantineFindings } from '@/features/documents/components/quarantine-findings'
import { documentHref } from '@/features/uploads/lib/upload-summary'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { isFiledMail } from '@/shared/config/project-formats'
import { QUARANTINE_DECISION_LIMIT, type QuarantineDecisionOutcome } from '@/lib/upload-screening/decisions-wire'
import { findingsOfItem, type FindingFilter, QuarantineSelection } from './quarantine-selection'

type PendingAction =
  | { kind: 'release' | 'delete'; item: QuarantineQueueItem }
  | { kind: 'releaseMany' | 'deleteMany'; ids: string[] }

const DONE: ReadonlySet<QuarantineDecisionOutcome> = new Set(['allowed', 'deleted', 'rechecking'])
const DONE_TOAST = {
  allow: 'quarantine.releasedMany',
  delete: 'quarantine.deletedMany',
  recheck: 'quarantine.recheckingMany',
} as const

const LEAVES_QUEUE: ReadonlySet<QuarantineDecisionOutcome> = new Set([
  'allowed',
  'deleted',
  'rechecking',
  'changed',
  'not_found',
])

function useProjectNames(): Map<string, string> {
  const [names, setNames] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    const controller = new AbortController()
    listProjects({ signal: controller.signal })
      .then((rows) => setNames(new Map(rows.map((row) => [row.id, row.name]))))
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  return names
}

export const QuarantineQueue: FC = () => {
  const t = useTranslations(organizationCopy)
  const tc = useTranslations(commonCopy)
  const [items, setItems] = useState<QuarantineQueueItem[] | null>(null)
  const [more, setMore] = useState(false)
  const latestLoad = useRef(0)
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const ask = (action: PendingAction): void => {
    setPending(action)
    setDialogOpen(true)
  }
  const projectNames = useProjectNames()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [filter, setFilter] = useState<FindingFilter>('all')

  const load = useCallback(async (signal?: AbortSignal) => {
    const run = (latestLoad.current += 1)
    setFailed(false)
    try {
      const { items: next, more: left } = await listQuarantineQueue(signal)
      if (run !== latestLoad.current) return
      setItems(next)
      setMore(left)
      setSelected((prev) => new Set(next.filter((item) => prev.has(item.id)).map((item) => item.id)))
    } catch {
      if (!signal?.aborted && run === latestLoad.current) setFailed(true)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const leave = (gone: ReadonlySet<string>): void => {
    setItems((prev) => {
      const left = prev?.filter((item) => !gone.has(item.id)) ?? null
      return more && left?.length === 0 ? null : left
    })
    if (more) void load()
  }
  const drop = (id: string): void => {
    setSelected((prev) => new Set([...prev].filter((selectedId) => selectedId !== id)))
    leave(new Set([id]))
  }

  const counts = useMemo(() => {
    const byFinding = new Map<FindingFilter, number>()
    for (const item of items ?? []) {
      for (const kind of findingsOfItem(item)) byFinding.set(kind, (byFinding.get(kind) ?? 0) + 1)
    }
    return byFinding
  }, [items])
  const activeFilter = filter !== 'all' && (counts.get(filter) ?? 0) === 0 ? 'all' : filter
  const shown = useMemo(
    () => (items ?? []).filter((item) => activeFilter === 'all' || findingsOfItem(item).has(activeFilter)),
    [items, activeFilter]
  )
  const selectedShown = shown.filter((item) => selected.has(item.id)).map((item) => item.id)

  const toggle = (id: string, on: boolean): void =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (!on) next.delete(id)
      else if (next.size < QUARANTINE_DECISION_LIMIT) next.add(id)
      return next
    })
  const selectAll = (all: boolean): void =>
    setSelected(all ? new Set(shown.slice(0, QUARANTINE_DECISION_LIMIT).map((item) => item.id)) : new Set())

  const decideMany = async (decision: 'allow' | 'delete' | 'recheck', ids: string[]): Promise<void> => {
    let results: Awaited<ReturnType<typeof decideQuarantinedDocuments>>
    try {
      results = await decideQuarantinedDocuments(decision, ids)
    } catch {
      toast.error(t('quarantine.decideError'))
      return
    }
    const gone = new Set(results.filter((result) => LEAVES_QUEUE.has(result.outcome)).map((result) => result.id))
    const done = results.filter((result) => DONE.has(result.outcome)).length
    const stuck = results.length - gone.size
    setSelected(new Set(ids.filter((id) => !gone.has(id))))
    leave(gone)
    if (done > 0) toast.success(t(DONE_TOAST[decision], { count: done }))
    if (stuck > 0) toast.error(t('quarantine.someFailed', { count: stuck }))
    if (!more && done + stuck < results.length) void load()
  }

  const release = async (item: QuarantineQueueItem): Promise<void> => {
    try {
      await releaseQuarantinedDocument(item.id)
      drop(item.id)
      toast.success(t(isFiledMail(item.filename) ? 'quarantine.releasedMail' : 'quarantine.released', { name: item.filename }))
    } catch (error) {
      if (error instanceof ApiRequestError && (error.status === 409 || error.status === 404)) {
        toast.error(t('quarantine.changed'))
        void load()
        return
      }
      toast.error(t('quarantine.releaseError'))
    }
  }

  const remove = async (item: QuarantineQueueItem): Promise<void> => {
    const outcome = await decideQuarantinedDocuments('delete', [item.id])
      .then((results) => results[0]?.outcome ?? 'failed')
      .catch(() => 'failed' as const)
    if (outcome === 'deleted') {
      drop(item.id)
      toast.success(t('quarantine.deleted', { name: item.filename }))
      return
    }
    const notInChat = item.scope === 'session' && outcome === 'not_found'
    toast.error(notInChat ? t('quarantine.deleteErrorSession') : outcome === 'changed' ? t('quarantine.changed') : t('quarantine.deleteError'))
    void load()
  }

  if (failed) {
    return (
      <EmptyState
        title={t('quarantine.loadError')}
        action={
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            {tc('actions.retry')}
          </Button>
        }
      />
    )
  }
  if (!items) return <QuarantineSkeleton />
  if (items.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title={t(more ? 'quarantine.more' : 'quarantine.empty')}
        description={more ? undefined : t('quarantine.emptyHint')}
        data-testid="quarantine-empty"
        className="animate-arrive"
      />
    )
  }

  return (
    <>
      <QuarantineSelection
        counts={counts}
        filter={activeFilter}
        onFilterChange={(next) => {
          setFilter(next)
          setSelected(new Set())
        }}
        shown={shown.length}
        selected={selectedShown.length}
        limit={QUARANTINE_DECISION_LIMIT}
        onSelectAll={selectAll}
        onClear={() => setSelected(new Set())}
        onRelease={() => ask({ kind: 'releaseMany', ids: selectedShown })}
        onDelete={() => ask({ kind: 'deleteMany', ids: selectedShown })}
        onRecheck={() => void decideMany('recheck', selectedShown)}
      />
      <ItemList as="ul" className="animate-arrive" aria-label={t('quarantine.listLabel')} data-testid="quarantine-queue">
        <PresentRows>
          {shown.map((item) => (
            <QuarantineRow
              key={item.id}
              item={item}
              projectName={item.projectId ? projectNames.get(item.projectId) : undefined}
              selected={selected.has(item.id)}
              onSelect={(on) => toggle(item.id, on)}
              onRelease={() => ask({ kind: 'release', item })}
              onDelete={() => ask({ kind: 'delete', item })}
            />
          ))}
        </PresentRows>
      </ItemList>
      {more && (
        <p className="text-muted-foreground text-sm" data-testid="quarantine-more">
          {t('quarantine.more')}
        </p>
      )}

      <ConfirmDialog
        open={dialogOpen && (pending?.kind === 'release' || pending?.kind === 'releaseMany')}
        onOpenChange={setDialogOpen}
        title={
          pending?.kind === 'releaseMany'
            ? t('quarantine.releaseManyTitle', { count: pending.ids.length })
            : t('quarantine.releaseTitle', { name: pending && 'item' in pending ? pending.item.filename : '' })
        }
        description={
          pending?.kind === 'releaseMany'
            ? t('quarantine.releaseManyDescription', { count: pending.ids.length })
            : t(pending && 'item' in pending && isFiledMail(pending.item.filename) ? 'quarantine.releaseMailDescription' : 'quarantine.releaseDescription')
        }
        confirmLabel={t('quarantine.release')}
        cancelLabel={tc('actions.cancel')}
        tone="warning"
        icon={ShieldOff}
        confirmTestId="quarantine-release-confirm"
        onConfirm={async () => {
          if (pending?.kind === 'releaseMany') await decideMany('allow', pending.ids)
          else if (pending?.kind === 'release') await release(pending.item)
        }}
      />
      <ConfirmDialog
        open={dialogOpen && (pending?.kind === 'delete' || pending?.kind === 'deleteMany')}
        onOpenChange={setDialogOpen}
        title={
          pending?.kind === 'deleteMany'
            ? t('quarantine.deleteManyTitle', { count: pending.ids.length })
            : t('quarantine.deleteTitle', { name: pending && 'item' in pending ? pending.item.filename : '' })
        }
        description={
          pending?.kind === 'deleteMany'
            ? t('quarantine.deleteManyDescription', { count: pending.ids.length })
            : t('quarantine.deleteDescription')
        }
        confirmLabel={t('quarantine.delete')}
        cancelLabel={tc('actions.cancel')}
        tone="destructive"
        icon={Trash2}
        confirmTestId="quarantine-delete-confirm"
        onConfirm={async () => {
          if (pending?.kind === 'deleteMany') await decideMany('delete', pending.ids)
          else if (pending?.kind === 'delete') await remove(pending.item)
        }}
      />
    </>
  )
}

export const QuarantineSkeleton: FC = () => {
  const tc = useTranslations(commonCopy)
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label={tc('states.loading')}>
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  )
}

const QuarantineRow: FC<{
  ref?: Ref<HTMLElement>
  item: QuarantineQueueItem
  projectName: string | undefined
  selected: boolean
  onSelect: (selected: boolean) => void
  onRelease: () => void
  onDelete: () => void
}> = ({ ref, item, projectName, selected, onSelect, onRelease, onDelete }) => {
  const t = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const hasReasons = (item.verdict?.reasons.length ?? 0) > 0

  const where =
    item.scope === 'office_shelf'
      ? t('quarantine.whereOfficeShelf')
      : item.scope === 'session'
        ? t('quarantine.whereSession')
        : projectName
          ? t('quarantine.whereProject', { name: projectName })
          : t('quarantine.whereProjectUnknown')
  const href = documentHref(item, item.id)

  return (
    <Item ref={ref} as="li" className="flex-wrap items-start hover:bg-transparent" data-testid={`quarantine-row-${item.id}`}>
      <Checkbox
        className="mt-0.5"
        checked={selected}
        onCheckedChange={(checked) => onSelect(checked === true)}
        aria-label={t('quarantine.selectRow', { name: item.filename })}
        data-testid={`quarantine-select-${item.id}`}
      />
      <ItemMedia>
        <FileWarning className="size-5 text-warning" aria-hidden />
      </ItemMedia>
      <ItemContent className="flex flex-col gap-1.5">
        <ItemTitle title={item.filename}>{item.filename}</ItemTitle>
        <ItemDescription>
          {where} · <TimeAgo date={item.quarantinedAt} locale={locale} />
        </ItemDescription>
        {/* The findings as the preview shows them, pages as text: „Ansehen"
            opens the document at the first one, where the pages are buttons.
            Also says when the content was only partly checked. */}
        {item.verdict && (
          <QuarantineFindings verdict={item.verdict} withoutSentence testId={`quarantine-findings-${item.id}`} />
        )}
        {!hasReasons && (
          <ItemDescription className="whitespace-normal">
            {item.held === 'unscreened' ? t('quarantine.unscreened') : t('quarantine.noReason')}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions className="w-full justify-end sm:w-auto">
        {href && (
          <Button variant="ghost" size="sm" asChild>
            <Link
              href={href}
              title={t('quarantine.openTitle', { name: item.filename })}
              data-testid={`quarantine-open-${item.id}`}
              data-attr="office-quarantine-open"
            >
              <Eye className="size-4" aria-hidden />
              {t('quarantine.open')}
            </Link>
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onRelease} data-testid={`quarantine-release-${item.id}`} data-attr="office-quarantine-release">
          {t('quarantine.release')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDelete} data-testid={`quarantine-delete-${item.id}`} data-attr="office-quarantine-delete">
          <Trash2 className="size-4" aria-hidden />
          {t('quarantine.delete')}
        </Button>
      </ItemActions>
    </Item>
  )
}
