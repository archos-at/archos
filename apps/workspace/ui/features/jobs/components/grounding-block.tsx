'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Check, FileText, Plus, X } from 'lucide-react'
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
import { FilterChip } from '@/features/documents'
import {
  searchDocuments,
  searchNorms,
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
}

const guidelineKey = (guideline: GroundingGuideline): string => `${guideline.kind}:${guideline.id}`

export function GroundingBlock({
  projectId,
  value,
  onChange,
  suggestedGuidelines = [],
  minDocuments = 0,
  guidelineNeed = 'optional',
}: GroundingBlockProps): JSX.Element {
  const t = useTranslations(tasksCopy)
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
  const short = minDocuments > 0 && value.documents.length < minDocuments

  return (
    <fieldset className="bg-desk flex flex-col gap-4 rounded-lg p-4" data-testid="grounding-block">
      <legend className="float-left flex w-full flex-wrap items-center gap-2">
        <span className="text-name">{t('grounding.legend')}</span>
        <span className="bg-sheet text-meta rounded-full px-2 py-0.5 font-medium shadow-press">
          {t('grounding.badge')}
        </span>
        <span className="text-meta text-muted-foreground ml-auto">{t('grounding.onlyThis')}</span>
      </legend>

      <div className="clear-both flex flex-col gap-1.5">
        <span className="text-meta text-foreground font-medium">{t('grounding.documents')}</span>
        <div className="bg-sheet rounded-lg shadow-press">
          {value.documents.length === 0 ? (
            <p className="text-meta text-muted-foreground px-3 py-2.5">{t('grounding.noDocuments')}</p>
          ) : (
            <ul>
              {value.documents.map((doc) => (
                <li
                  key={doc.documentId}
                  className="border-hairline flex h-10 items-center gap-2.5 border-b px-3 text-sm last:border-b-0"
                  data-testid="grounding-document"
                >
                  <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{doc.name}</span>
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
            </ul>
          )}
          <div className="px-1.5 py-1.5">
            <DocumentPicker
              projectId={projectId}
              chosen={value.documents}
              onApply={(documents) => onChange({ ...value, documents })}
              trigger={
                <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" data-testid="grounding-add">
                  <Plus className="size-3.5" aria-hidden />
                  {t('grounding.addDocuments')}
                </Button>
              }
            />
          </div>
        </div>
        {short && (
          <p className="text-meta text-muted-foreground">{t('grounding.needsDocuments', { count: minDocuments })}</p>
        )}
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
  onApply: (documents: GroundingDocument[]) => void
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
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="flex w-[min(25rem,calc(100vw-2rem))] flex-col p-0" data-testid="grounding-picker">
        <div className="flex flex-col gap-2.5 px-4 pb-2.5 pt-3.5">
          <span className="text-name">{single ? t('grounding.guidelinePickerTitle') : t('grounding.pickerTitle')}</span>
          <SearchField value={q} onChange={setQ} placeholder={t('grounding.pickerSearch')} label={t('grounding.pickerSearch')} size="sm" />
          <div className="flex gap-1.5">
            <FilterChip label={t('grounding.pickerProject')} active={shelf === 'project'} onClick={() => setShelf('project')} data-testid="grounding-shelf-project" />
            <FilterChip label={t('grounding.pickerOffice')} active={shelf === 'office'} onClick={() => setShelf('office')} data-testid="grounding-shelf-office" />
          </div>
        </div>
        <div className="max-h-72 overflow-y-auto px-1.5">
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
                    <label className="border-hairline hover:bg-hover flex h-10 cursor-pointer items-center gap-2.5 rounded-sm border-b px-2.5 text-sm last:border-b-0">
                      <Checkbox checked={on} onCheckedChange={() => toggle(doc)} aria-label={doc.name} />
                      <span className="min-w-0 flex-1 truncate">{doc.name}</span>
                      {doc.updatedAt && (
                        <span className="text-meta text-muted-foreground shrink-0 tabular-nums">
                          {formatDate(doc.updatedAt, locale)}
                        </span>
                      )}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="border-hairline flex items-center justify-between border-t px-4 py-2.5">
          <span className="text-meta text-muted-foreground">{t('grounding.pickerChosen', { count: picked.size })}</span>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onApply([...picked.values()])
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

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setRows(null)
    searchNorms(query, controller.signal)
      .then(setRows)
      .catch(() => {
        if (!controller.signal.aborted) setRows([])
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
      <PopoverContent align="start" className="flex w-[min(25rem,calc(100vw-2rem))] flex-col gap-2 p-3">
        <SearchField value={q} onChange={setQ} placeholder={t('grounding.guideline')} label={t('grounding.guideline')} size="sm" />
        <ul className="max-h-64 overflow-y-auto">
          {rows === null ? (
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
