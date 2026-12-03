'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { SearchField } from '@/components/ui/search-field'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { roomScheduleCopy } from '@/i18n/namespaces/room-schedule'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import type { RoomScheduleCheck, ScheduleCandidate } from '../../../hooks/use-room-schedule-check'

const SEARCH_FROM = 7

const kindOf = (filename: string): 'sheet' | 'text' | 'pdf' => {
  const name = filename.toLowerCase()
  if (name.endsWith('.pdf')) return 'pdf'
  return name.endsWith('.xlsx') || name.endsWith('.xlsm') ? 'sheet' : 'text'
}

function Choices({
  candidates,
  chosen,
  onChoose,
}: {
  candidates: readonly ScheduleCandidate[]
  chosen: string | null
  onChoose: (id: string) => void
}): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  return (
    <RadioGroup
      value={chosen ?? ''}
      onValueChange={onChoose}
      aria-label={t('picker.title')}
      className="max-h-72 gap-0.5 overflow-y-auto"
      data-testid="room-schedule-choices"
    >
      {candidates.map((candidate) => {
        const kind = kindOf(candidate.filename)
        const Icon = kind === 'pdf' ? FileText : FileSpreadsheet
        return (
          <label
            key={candidate.id}
            htmlFor={`schedule-${candidate.id}`}
            className="hover:bg-hover has-[[data-state=checked]]:bg-selected flex cursor-pointer items-center gap-3 rounded-control px-2.5 py-2 pointer-coarse:min-h-11"
          >
            <RadioGroupItem id={`schedule-${candidate.id}`} value={candidate.id} />
            <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="text-foreground flex text-sm">
                <MiddleTruncate text={candidate.filename} tail={10} />
              </span>
              <span className="text-muted-foreground block text-xs">{t(`picker.kinds.${kind}`)}</span>
            </span>
          </label>
        )
      })}
    </RadioGroup>
  )
}

export function SchedulePicker({ check }: { check: RoomScheduleCheck }): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(check.schedule?.id ?? null)
  const { candidates } = check
  const open = check.phase === 'picking'
  const list = useMemo(() => (Array.isArray(candidates) ? candidates : []), [candidates])
  useEffect(() => {
    if (open && chosen === null && list.length > 0) setChosen(list[0].id)
  }, [open, chosen, list])
  const needle = query.trim().toLowerCase()
  const shown = needle ? list.filter((candidate) => candidate.filename.toLowerCase().includes(needle)) : list
  const picked = list.find((candidate) => candidate.id === chosen) ?? null

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : check.cancelPick())}>
      <DialogContent className="sm:max-w-lg" data-testid="room-schedule-picker">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            if (picked) void check.run(picked)
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('picker.title')}</DialogTitle>
            <DialogDescription>{t('picker.description')}</DialogDescription>
          </DialogHeader>
          {list.length >= SEARCH_FROM && (
            <SearchField value={query} onChange={setQuery} placeholder={t('picker.search')} label={t('picker.search')} />
          )}
          {candidates === 'loading' ? (
            <p role="status" className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
              <Spinner size="sm" />
              {t('picker.loading')}
            </p>
          ) : candidates === 'error' ? (
            <div role="alert" className="space-y-3 py-6 text-sm">
              <p className="text-muted-foreground">{t('picker.loadError')}</p>
              <Button type="button" variant="secondary" size="sm" onClick={check.choose} data-testid="room-schedule-picker-retry">
                {t('panel.retry')}
              </Button>
            </div>
          ) : list.length === 0 ? (
            <p className="text-muted-foreground py-6 text-sm" data-testid="room-schedule-picker-empty">
              {t('picker.empty')}
            </p>
          ) : shown.length === 0 ? (
            <p className="text-muted-foreground py-6 text-sm">{t('picker.noMatch', { query })}</p>
          ) : (
            <Choices candidates={shown} chosen={chosen} onChoose={setChosen} />
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={check.cancelPick} data-testid="room-schedule-picker-cancel">
              {t('picker.cancel')}
            </Button>
            <Button type="submit" disabled={!picked} data-testid="room-schedule-compare">
              {t('picker.compare')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
