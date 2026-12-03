'use client'

import { memo, type JSX } from 'react'
import { Check, CircleHelp, ListMinus, MapPinOff, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { roomScheduleCopy } from '@/i18n/namespaces/room-schedule'
import { cn } from '@/lib/utils'
import { areaNote, deviations, formatArea, rowPlace, type Finding, type FindingGroup } from '../../../lib/room-schedule-findings'
import { markRowClassName } from '../mark-row'

export const GROUP_ICON: Record<FindingGroup, { icon: LucideIcon; tone: string }> = {
  differs: { icon: TriangleAlert, tone: 'text-warning' },
  undecided: { icon: CircleHelp, tone: 'text-muted-foreground' },
  only_in_plan: { icon: MapPinOff, tone: 'text-muted-foreground' },
  only_in_schedule: { icon: ListMinus, tone: 'text-muted-foreground' },
  matches: { icon: Check, tone: 'text-success' },
}

function details(t: ReturnType<typeof useTranslations>, locale: string, finding: Finding): string[] {
  if (finding.compared) {
    const note = areaNote(t, locale, finding.compared)
    const lines = deviations(t, locale, finding.compared)
    if (finding.compared.matched_by === 'name') lines.push(t('room.byName'))
    return note ? [...lines, note] : lines
  }
  if (finding.group === 'undecided') {
    return [t('room.twice', { number: finding.number ?? '', places: finding.rows.map((row) => rowPlace(t, row)).join(', ') })]
  }
  const area = finding.plan?.area ?? finding.row?.area ?? null
  return area === null ? [] : [formatArea(locale, area)]
}

function place(t: ReturnType<typeof useTranslations>, finding: Finding): string {
  const parts = [
    finding.row ? t('room.inSchedule', { place: rowPlace(t, finding.row) }) : null,
    finding.plan ? t('room.planPage', { page: finding.plan.page }) : null,
  ]
  return parts.filter(Boolean).join(' · ')
}

export const FindingRow = memo(function FindingRow({
  finding,
  active,
  onShow,
  number = null,
}: {
  finding: Finding
  active: boolean
  onShow: (finding: Finding) => void
  number?: number | null
}): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const { locale } = useLocale()
  const { icon: Icon, tone } = GROUP_ICON[finding.group]
  const title = finding.name ?? t('room.unnamed')
  const content = (
    <>
      {number !== null ? (
        <span className="bg-foreground text-background text-meta mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full font-medium tabular-nums" data-testid="room-schedule-number">
          {number}
        </span>
      ) : (
        <Icon className={cn('mt-0.5 size-4 shrink-0', tone)} aria-hidden />
      )}
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="text-foreground flex items-baseline gap-2 text-sm">
          <span className="font-mono text-xs tabular-nums">{finding.number ?? t('room.unnumbered')}</span>
          <span className="min-w-0 truncate font-medium">{title}</span>
        </span>
        {details(t, locale, finding).map((line) => (
          <span key={line} className="text-foreground/85 block text-xs leading-5">
            {line}
          </span>
        ))}
        <span className="text-muted-foreground block text-[11px]">{place(t, finding)}</span>
      </span>
    </>
  )
  if (!finding.plan) {
    return (
      <li className="flex gap-3 px-2.5 py-2.5" data-testid="room-schedule-row">
        {content}
      </li>
    )
  }
  return (
    <li>
      <button
        type="button"
        data-testid="room-schedule-row"
        aria-current={active || undefined}
        title={t('panel.showOnPlan', { room: [finding.number, title].filter(Boolean).join(' ') })}
        onClick={() => onShow(finding)}
        className={cn(markRowClassName(active), 'items-start')}
      >
        {content}
      </button>
    </li>
  )
})
