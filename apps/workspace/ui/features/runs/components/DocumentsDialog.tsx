'use client'

import { useMemo, useState, type FC } from 'react'
import { BookOpen, Ban, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { asShelf, type Shelf } from '@/lib/source-kinds'
import { useTranslations } from '@/i18n'
import { runsCopy } from '@/i18n/namespaces/runs'
import { planDocumentLabel, type PlanDocument } from '@/lib/runs/plan-documents'
import { cn } from '@/lib/utils'

export type DocumentsRole = 'basis' | 'excluded' | null

export interface DocumentsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  documents: readonly PlanDocument[]
  basis: readonly string[]
  excluded: readonly string[]
  onChange: (next: { basis: string[]; excluded: string[] }) => void
}

const fold = (name: string): string => name.trim().toLocaleLowerCase()

const shelfKey = (shelf: string | undefined): Shelf | null => asShelf(shelf) ?? null

export const DocumentsDialog: FC<DocumentsDialogProps> = ({
  open,
  onOpenChange,
  documents,
  basis,
  excluded,
  onChange,
}) => {
  const t = useTranslations(runsCopy)
  const [query, setQuery] = useState('')
  const rows = useMemo(() => {
    const needle = fold(query)
    if (!needle) return documents
    return documents.filter(
      (doc) => fold(planDocumentLabel(doc)).includes(needle) || fold(doc.name).includes(needle)
    )
  }, [documents, query])

  const roleOf = (doc: PlanDocument): DocumentsRole => {
    const key = fold(doc.name)
    if (basis.some((name) => fold(name) === key)) return 'basis'
    if (excluded.some((name) => fold(name) === key)) return 'excluded'
    return null
  }

  const setRole = (doc: PlanDocument, role: DocumentsRole): void => {
    const key = fold(doc.name)
    const next = {
      basis: basis.filter((name) => fold(name) !== key),
      excluded: excluded.filter((name) => fold(name) !== key),
    }
    if (role) next[role].push(doc.name)
    onChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="documents-dialog">
        <DialogHeader>
          <DialogTitle>{t('documents.pickTitle')}</DialogTitle>
          <DialogDescription>{t('documents.pickDescription')}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('documents.searchPlaceholder')}
            aria-label={t('documents.search')}
            className="h-9 pl-8"
          />
        </div>
        <ul
          className="border-border divide-border max-h-80 divide-y overflow-y-auto rounded-md border"
          aria-label={t('documents.list')}
          data-testid="documents-list"
        >
          {rows.length === 0 && (
            <li className="text-muted-foreground px-3 py-6 text-center text-sm">
              {t('documents.empty')}
            </li>
          )}
          {rows.map((doc) => {
            const role = roleOf(doc)
            const shelf = shelfKey(doc.shelf)
            return (
              <li
                key={doc.name}
                className="flex items-center gap-2 px-3 py-2"
                data-testid="documents-row"
                data-role={role ?? undefined}
              >
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block truncate text-sm" title={doc.name}>
                    {planDocumentLabel(doc)}
                  </span>
                  {shelf && (
                    <span className="text-muted-foreground text-[11px]">
                      {t(`documents.shelf.${shelf}`)}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 gap-1" role="group" aria-label={planDocumentLabel(doc)}>
                  <button
                    type="button"
                    aria-pressed={role === 'basis'}
                    aria-label={t('documents.markRead', { name: planDocumentLabel(doc) })}
                    onClick={() => setRole(doc, role === 'basis' ? null : 'basis')}
                    className={cn(
                      'focus-visible:ring-ring/60 rounded-md focus-visible:ring-2'
                    )}
                  >
                    <Chip size="sm" variant={role === 'basis' ? 'default' : 'outline'}>
                      <BookOpen className="size-3" aria-hidden />
                      {t('documents.read')}
                    </Chip>
                  </button>
                  <button
                    type="button"
                    aria-pressed={role === 'excluded'}
                    aria-label={t('documents.markExcluded', { name: planDocumentLabel(doc) })}
                    onClick={() =>
                      setRole(doc, role === 'excluded' ? null : 'excluded')
                    }
                    className="focus-visible:ring-ring/60 rounded-md focus-visible:ring-2"
                  >
                    <Chip size="sm" variant={role === 'excluded' ? 'destructive' : 'outline'}>
                      <Ban className="size-3" aria-hidden />
                      {t('documents.exclude')}
                    </Chip>
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            {t('documents.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
