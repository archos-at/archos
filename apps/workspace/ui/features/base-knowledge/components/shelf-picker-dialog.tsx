'use client'

import { useEffect, useState, type JSX } from 'react'
import { listShelfCandidates, type ShelfCandidate } from '@/adapters/api/base-knowledge-client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SearchField } from '@/components/ui/search-field'
import { Skeleton } from '@/components/ui/skeleton'
import { LoadError } from '@/components/ui/load-error'
import { useTranslations } from '@/i18n'
import { baseKnowledgeCopy } from '@/i18n/namespaces/base-knowledge'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

interface ShelfPickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (documentId: string) => Promise<void>
}

export function ShelfPickerDialog({
  open,
  onOpenChange,
  onPick,
}: ShelfPickerDialogProps): JSX.Element {
  const t = useTranslations(baseKnowledgeCopy)
  const [candidates, setCandidates] = useState<ShelfCandidate[] | null>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const query = useDebouncedValue(search, 250)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setFailed(false)
    listShelfCandidates(query)
      .then((list) => !cancelled && setCandidates(list))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [open, query, attempt])

  const take = async (candidate: ShelfCandidate) => {
    setBusy(candidate.id)
    try {
      await onPick(candidate.id)
      setCandidates((current) => current?.filter(({ id }) => id !== candidate.id) ?? null)
      onOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('shelfPicker.title')}</DialogTitle>
          <DialogDescription>{t('shelfPicker.description')}</DialogDescription>
        </DialogHeader>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t('shelfPicker.search')}
          label={t('shelfPicker.search')}
          clearLabel={t('filter.clear')}
        />
        <ShelfCandidates
          candidates={candidates}
          failed={failed}
          busy={busy}
          onRetry={() => setAttempt((n) => n + 1)}
          onTake={(candidate) => void take(candidate)}
        />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with the dialog's body, so the height it glides from is measured while the list still loads. */
function ShelfCandidates({
  candidates,
  failed,
  busy,
  onRetry,
  onTake,
}: {
  candidates: ShelfCandidate[] | null
  failed: boolean
  busy: string | null
  onRetry: () => void
  onTake: (candidate: ShelfCandidate) => void
}): JSX.Element {
  const t = useTranslations(baseKnowledgeCopy)
  return (
    <div>
      {failed ? (
        <LoadError title={t('shelfPicker.loadError')} onRetry={onRetry} />
      ) : candidates === null ? (
        <div className="flex flex-col gap-2 py-2" aria-hidden>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : candidates.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('shelfPicker.none')}</p>
      ) : (
        <ul className="max-h-80 divide-y overflow-y-auto" data-testid="base-knowledge-shelf-candidates">
          {candidates.slice(0, 50).map((candidate) => (
            <li key={candidate.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-sm">{candidate.name}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy !== null}
                loading={busy === candidate.id}
                onClick={() => onTake(candidate)}
              >
                {t('shelfPicker.take')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
