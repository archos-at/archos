'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileText, Plus, X } from 'lucide-react'
import { PresentRows } from '@/components/motion/presence-list'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchField } from '@/components/ui/search-field'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { formatDate } from '@/lib/format'
import type { GroundingDocument, GroundingGuideline, TaskGrounding } from '@/lib/tasks/grounding'
import type { TemplateGuidelineNeed } from '@/lib/task-templates/wire'
import { FilterChip } from '@/components/ui/filter-chip'
import { basisScope } from '../lib/basis-scope'
import {
  searchDocuments,
  searchNorms,
  type DocumentDetail,
  type DocumentShelf,
  type PickableDocument,
} from '../lib/grounding-sources'

export const EMPTY_GROUNDING: TaskGrounding = { documents: [], guidelines: [] }

interface GroundingBlockProps {
  projectId: string
  value: TaskGrounding
  onChange: (next: TaskGrounding) => void
  suggestedGuidelines?: readonly GroundingGuideline[]
  minDocuments?: number
  guidelineNeed?: TemplateGuidelineNeed
  details?: Readonly<Record<string, DocumentDetail>>
  hiddenDocuments?: number
}

const detailLine = (detail: DocumentDetail | undefined): string =>
  [detail?.folder, detail?.version].filter(Boolean).join(' · ')

const guidelineKey = (guideline: GroundingGuideline): string => `${guideline.kind}:${guideline.id}`

export function GroundingBlock({
  projectId,
  value,
  onChange,
  suggestedGuidelines = [],
  minDocuments = 0,
  guidelineNeed = 'optional',
  details: knownDetails = {},
  hiddenDocuments = 0,
}: GroundingBlockProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [picked, setPicked] = useState<Record<string, DocumentDetail>>({})
  const docsRef = useRef<HTMLDivElement>(null)
  const docsKey = value.documents.map((doc) => `${doc.documentId}:${doc.name}`).join('|')
  useSwapFade(docsRef, docsKey)
  useHeightGlide(docsRef, docsKey)
  const details = { ...knownDetails, ...picked }
  const chosen = new Set(value.guidelines.map(guidelineKey))
  const offered = useMemo(() => {
    const seen = new Set<string>()
    return [...suggestedGuidelines, ...value.guidelines].filter((guideline) => {
      const key = guidelineKey(guideline)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [suggestedGuidelines, value.guidelines])

  const incomplete =
    value.documents.length < minDocuments || (guidelineNeed === 'required' && value.guidelines.length === 0)

  const removeDocument = (documentId: string) =>
    onChange({ ...value, documents: value.documents.filter((doc) => doc.documentId !== documentId) })
  const toggleGuideline = (guideline: GroundingGuideline) => {
    const key = guidelineKey(guideline)
    onChange({
      ...value,
      guidelines: chosen.has(key)
        ? value.guidelines.filter((g) => guidelineKey(g) !== key)
        : [...value.guidelines, guideline],
    })
  }

  return (
    <fieldset className="bg-desk flex flex-col gap-4 rounded-lg p-4" data-testid="grounding-block">
      <legend className="float-left flex w-full flex-wrap items-center gap-2">
        <span className="text-name">{t('grounding.legend')}</span>
        <span className="bg-sheet text-meta rounded-full px-2 py-0.5 font-medium shadow-press">
          {t('grounding.badge')}
        </span>
      </legend>

      {!incomplete && (
        <p role="status" className="text-meta text-muted-foreground clear-both" data-testid="grounding-scope">
          {t(`grounding.scope.${basisScope({ ...value, hiddenDocuments })}`)}
        </p>
      )}

      <div className="clear-both flex flex-col gap-1.5">
        <span className="text-meta text-foreground font-medium">{t('grounding.documents')}</span>
        <div className="bg-sheet rounded-lg shadow-press">
          <div ref={docsRef}>
            {hiddenDocuments > 0 && (
              <p className="text-meta text-muted-foreground px-3 py-2.5" data-testid="grounding-hidden">
                {t('grounding.hiddenKept', { count: hiddenDocuments })}
              </p>
            )}
            {value.documents.length + hiddenDocuments === 0 ? (
              <p className="text-meta text-muted-foreground px-3 py-2.5" data-testid="grounding-empty">
                {minDocuments > 0 ? t('grounding.needsDocuments', { count: minDocuments }) : t('grounding.noDocuments')}
              </p>
            ) : (
              <ul>
                <PresentRows>
                  {value.documents.map((doc) => (
                    <li
                      key={doc.documentId}
                      className="border-hairline flex h-12 items-center gap-2.5 border-b px-3 text-sm last:border-b-0"
                      data-testid="grounding-document"
                    >
                      <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{doc.name}</span>
                        {detailLine(details[doc.documentId]) && (
                          <span className="text-meta text-muted-foreground truncate" data-testid="grounding-document-detail">
                            {detailLine(details[doc.documentId])}
                          </span>
                        )}
                      </span>
                      <Button
                        data-testid="grounding-document-remove"
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={t('grounding.removeDocument', { name: doc.name })}
                        onClick={() => removeDocument(doc.documentId)}
                      >
                        <X className="size-3.5" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </PresentRows>
              </ul>
            )}
          </div>
          <div className="px-1.5 py-1.5">
            <DocumentPicker
              projectId={projectId}
              chosen={value.documents}
              onApply={(documents, found) => {
                setPicked((prev) => ({ ...prev, ...found }))
                onChange({ ...value, documents })
              }}
              trigger={
                <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" data-testid="grounding-add">
                  <Plus className="size-3.5" aria-hidden />
                  {t('grounding.addDocuments')}
                </Button>
              }
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-meta text-foreground font-medium">
          {t('grounding.guideline')}{' '}
          <span className="text-muted-foreground font-normal">
            {guidelineNeed === 'required' ? t('grounding.required') : t('grounding.optional')}
          </span>
        </span>
        <div className="flex flex-wrap gap-2" data-testid="grounding-guidelines">
          <FilterChip
            data-testid="grounding-guideline-none"
            label={t('grounding.none')}
            active={value.guidelines.length === 0}
            onClick={() => onChange({ ...value, guidelines: [] })}
          />
          {offered.map((guideline) => (
            <FilterChip
              key={guidelineKey(guideline)}
              data-testid="grounding-guideline-toggle"
              label={guideline.label}
              active={chosen.has(guidelineKey(guideline))}
              onClick={() => toggleGuideline(guideline)}
            />
          ))}
          <NormPicker onPick={(guideline) => !chosen.has(guidelineKey(guideline)) && toggleGuideline(guideline)} />
          <DocumentPicker
            projectId={projectId}
            single
            initialShelf="office"
            chosen={[]}
            onApply={([doc]) => {
              if (!doc) return
              const guideline: GroundingGuideline = { kind: 'document', id: doc.documentId, label: doc.name }
              if (!chosen.has(guidelineKey(guideline))) toggleGuideline(guideline)
            }}
            trigger={
              <Button type="button" size="sm" variant="ghost" data-testid="grounding-office-guideline-open" className="text-muted-foreground rounded-full">
                {t('grounding.officeGuideline')}
              </Button>
            }
          />
        </div>
      </div>
    </fieldset>
  )
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

interface DocumentPickerProps {
  projectId: string
  chosen: readonly GroundingDocument[]
  onApply: (documents: GroundingDocument[], details: Record<string, DocumentDetail>) => void
  trigger: JSX.Element
  single?: boolean
  initialShelf?: DocumentShelf
}

function DocumentPicker({
  projectId,
  chosen,
  onApply,
  trigger,
  single = false,
  initialShelf = 'project',
}: DocumentPickerProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const [shelf, setShelf] = useState<DocumentShelf>(initialShelf)
  const [q, setQ] = useState('')
  const query = useDebounced(q, 200)
  const [rows, setRows] = useState<PickableDocument[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<Map<string, GroundingDocument>>(new Map())
  const [found, setFound] = useState<Record<string, DocumentDetail>>({})
  const listRef = useRef<HTMLDivElement>(null)
  const listKey = failed
    ? 'failed'
    : rows === null
      ? 'loading'
      : rows.length === 0
        ? `${shelf}:empty:${query}`
        : `${shelf}:${rows.map((row) => row.id).join('|')}`
  useSwapFade(listRef, listKey)

  useEffect(() => {
    if (open) setPicked(new Map(chosen.map((doc) => [doc.documentId, doc])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setRows(null)
    setFailed(false)
    searchDocuments(projectId, shelf, query, controller.signal)
      .then(setRows)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [open, projectId, shelf, query])

  const toggle = (doc: PickableDocument) => {
    setPicked((prev) => {
      const next = new Map(single ? [] : prev)
      if (prev.has(doc.id) && !single) next.delete(doc.id)
      else next.set(doc.id, { documentId: doc.id, name: doc.name })
      return next
    })
    setFound((prev) => ({ ...prev, [doc.id]: { folder: doc.folder, version: doc.version } }))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="flex w-[min(25rem,calc(100vw-2rem))] flex-col p-0"
        data-testid="grounding-picker"
      >
        <div className="flex flex-col gap-2.5 px-4 pb-2.5 pt-3.5">
          <span className="text-name">{single ? t('grounding.guidelinePickerTitle') : t('grounding.pickerTitle')}</span>
          <SearchField value={q} onChange={setQ} placeholder={t('grounding.pickerSearch')} label={t('grounding.pickerSearch')} size="sm" />
          <div className="flex gap-1.5">
            <FilterChip label={t('grounding.pickerProject')} active={shelf === 'project'} onClick={() => setShelf('project')} data-testid="grounding-shelf-project" />
            <FilterChip label={t('grounding.pickerOffice')} active={shelf === 'office'} onClick={() => setShelf('office')} data-testid="grounding-shelf-office" />
          </div>
        </div>
        <div className="h-72 overflow-y-auto px-1.5" data-testid="grounding-picker-list">
          <div ref={listRef}>
            {failed ? (
              <p className="text-meta text-muted-foreground px-3 py-3">{t('grounding.pickerError')}</p>
            ) : rows === null ? (
              <p className="text-muted-foreground flex items-center px-3 py-3"><Spinner size="sm" aria-hidden /></p>
            ) : rows.length === 0 ? (
              <p className="text-meta text-muted-foreground px-3 py-3">{t('grounding.pickerEmpty')}</p>
            ) : (
              <ul>
                {rows.map((doc) => {
                  const on = picked.has(doc.id)
                  return (
                    <li key={doc.id}>
                      <label className="border-hairline hover:bg-hover flex h-12 cursor-pointer items-center gap-2.5 rounded-sm border-b px-2.5 text-sm last:border-b-0">
                        <Checkbox checked={on} onCheckedChange={() => toggle(doc)} aria-label={doc.name} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">{doc.name}</span>
                          {doc.folder && <span className="text-meta text-muted-foreground truncate">{doc.folder}</span>}
                        </span>
                        <span className="text-meta text-muted-foreground flex shrink-0 flex-col items-end tabular-nums">
                          {doc.version && <span>{doc.version}</span>}
                          {doc.updatedAt && <span>{formatDate(doc.updatedAt, locale)}</span>}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
        <div className="border-hairline flex items-center justify-between border-t px-4 py-2.5">
          <span className="text-meta text-muted-foreground">{t('grounding.pickerChosen', { count: picked.size })}</span>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onApply([...picked.values()], found)
              setOpen(false)
            }}
            data-testid="grounding-apply"
          >
            {t('grounding.pickerApply')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function NormPicker({ onPick }: { onPick: (guideline: GroundingGuideline) => void }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const query = useDebounced(q, 200)
  const [rows, setRows] = useState<{ id: string; short: string; title: string }[] | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [failed, setFailed] = useState(false)
  const listKey = failed ? 'failed' : rows === null ? 'loading' : rows.length === 0 ? `empty:${query}` : rows.map((row) => row.id).join('|')
  useSwapFade(listRef, listKey)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setRows(null)
    setFailed(false)
    searchNorms(query, controller.signal)
      .then(setRows)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [open, query])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="text-muted-foreground rounded-full" data-testid="grounding-norm">
          <Plus className="size-3.5" aria-hidden />
          {t('grounding.guideline')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="flex w-[min(25rem,calc(100vw-2rem))] flex-col gap-2 p-3"
      >
        <SearchField value={q} onChange={setQ} placeholder={t('grounding.guideline')} label={t('grounding.guideline')} size="sm" />
        <ul ref={listRef} className="h-64 overflow-y-auto">
          {failed ? (
            <li className="text-meta text-muted-foreground px-2 py-2">{t('grounding.guidelineSearchError')}</li>
          ) : rows === null ? (
            <li className="text-muted-foreground flex items-center px-2 py-2"><Spinner size="sm" aria-hidden /></li>
          ) : rows.length === 0 ? (
            <li className="text-meta text-muted-foreground px-2 py-2">{t('grounding.pickerEmpty')}</li>
          ) : (
            rows.map((norm) => (
              <li key={norm.id}>
                <button
                  type="button"
                  data-testid="grounding-norm-pick"
                  className={cn('hover:bg-hover flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left')}
                  onClick={() => {
                    onPick({ kind: 'norm', id: norm.id, label: norm.short })
                    setOpen(false)
                  }}
                >
                  <span className="text-name flex items-center gap-1.5">
                    <Check className="size-3.5 opacity-0" aria-hidden />
                    {norm.short}
                  </span>
                  <span className="text-meta text-muted-foreground pl-5">{norm.title}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
