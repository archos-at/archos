'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import Link from 'next/link'
import { Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import type { DerivationReview, IntakeBuilding, IntakeDecision, Suggestion, SuggestionGroup } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { usePressed } from '../../hooks/use-pressed'
import { buildingNumber } from '../../lib/display'
import { SourcePeek } from './source-peek'
import { EditValue } from './edit-value'
import { NoteDot } from '../setup-frame'
import { findings, restByTopic, shortLabel, TOP_FINDINGS, topFindings, wasEntered } from './profile-review'

interface Decide {
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
}

const SHARED_SHOWN = 3
const ROW = 'border-border/60 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-t px-[18px] py-2.5'

export interface MissingValue {
  key: string
  label: string
  where: string | null
}

export function FindingsCard({
  projectId,
  groups,
  derivations,
  buildings,
  chosen,
  missing,
  reading,
  editable,
  ...decide
}: Decide & {
  projectId: string
  groups: readonly SuggestionGroup[]
  derivations: readonly DerivationReview[]
  buildings: readonly IntakeBuilding[]
  chosen: string | null
  missing: readonly MissingValue[]
  reading: boolean
  editable: boolean
}): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const [open, setOpen] = useState(false)
  const all = findings(groups)
  const building = buildings.length > 1 ? buildings.find((candidate) => candidate.id === chosen) : undefined
  const only = (keep: (item: Suggestion) => boolean) => groups.map((group) => ({ ...group, items: group.items.filter(keep) }))
  const top = building
    ? topFindings(only((item) => item.buildingId === building.id), derivations)
    : topFindings(groups, derivations, TOP_FINDINGS - missing.length)
  const shared = building ? topFindings(only((item) => item.buildingId === null), derivations, SHARED_SHOWN) : []
  const rest = restByTopic(groups, [...top, ...shared])
  const confirmed = all.filter((item) => item.state === 'confirmed').length
  const named = buildings.length > 1 || new Set(all.map((item) => item.buildingId).filter(Boolean)).size > 1 ? buildings : null
  const restCount = rest.reduce((sum, group) => sum + group.items.length, 0)

  return (
    <section
      aria-labelledby="profile-findings-heading"
      className="bg-card min-w-0 rounded-surface shadow-xs"
      data-testid="profile-findings"
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <header className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 px-[18px] py-2">
          <h2 id="profile-findings-heading" className="text-base font-medium">
            {t('findings.heading')}
          </h2>
          {all.length > 0 && (
            <p className="text-muted-foreground shrink-0 text-sm tabular-nums" data-testid="profile-findings-counts">
              {t('findings.counts', { total: all.length, confirmed })}
              {missing.length > 0 && ` · ${t('findings.missingCount', { count: missing.length })}`}
            </p>
          )}
          {reading && <p className="text-muted-foreground basis-full text-sm">{t('findings.reading')}</p>}
        </header>

        {all.length === 0 && missing.length === 0 ? (
          <p className="text-muted-foreground border-border border-t px-[18px] py-6 text-sm">{t('findings.empty')}</p>
        ) : (
          <>
            {building && <BuildingHeading count={top.length}>{building.name}</BuildingHeading>}
            <FindingRows items={top} buildings={null} testId="profile-findings-top" {...decide} />
            {missing.length > 0 && (
              <ul data-testid="profile-findings-missing">
                {missing.map((value) => (
                  <li key={value.key} className={ROW}>
                    <span className="min-w-0">
                      <span className="text-muted-foreground block text-sm">{value.label}</span>
                      <span className="text-warning flex items-center gap-2 text-[15px] font-medium">
                        <NoteDot />
                        {t('findings.missing')}
                      </span>
                    </span>
                    {value.where && (
                      <span className="text-muted-foreground max-w-44 text-right text-[13px]">{t('findings.where', { where: value.where })}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {shared.length > 0 && (
              <>
                <BuildingHeading count={shared.length}>{t('findings.shared')}</BuildingHeading>
                <FindingRows items={shared} buildings={null} testId="profile-findings-shared" {...decide} />
              </>
            )}
            <CollapsibleContent data-testid="profile-findings-rest">
              {rest.map((group) => (
                <div key={group.stage} data-testid={`profile-topic-${group.stage}`}>
                  <SectionLabel as="h3" className="border-border border-t px-[18px] pb-2 pt-3.5">
                    {group.title}
                  </SectionLabel>
                  <FindingRows items={group.items} buildings={named} {...decide} />
                </div>
              ))}
            </CollapsibleContent>
          </>
        )}

        {(restCount > 0 || editable) && (
          <footer className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-[18px] py-3">
            {restCount > 0 ? (
              <CollapsibleTrigger asChild>
                <Button type="button" variant="inline" className="touch-target text-sm">
                  {open ? t('findings.showLess') : t('findings.showAll', { count: all.length })}
                </Button>
              </CollapsibleTrigger>
            ) : (
              <span />
            )}
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
              {editable && (
                <Link
                  href={`/app/projects/${encodeURIComponent(projectId)}/intake`}
                  aria-label={t('findings.editorAria')}
                  className="text-muted-foreground hover:text-foreground flex touch-target items-center text-sm underline-offset-4 hover:underline"
                >
                  {t('findings.editor')}
                </Link>
              )}
            </div>
          </footer>
        )}
      </Collapsible>
    </section>
  )
}

function FindingRows({
  items,
  buildings,
  testId,
  ...decide
}: Decide & { items: readonly Suggestion[]; buildings: readonly IntakeBuilding[] | null; testId?: string }): JSX.Element {
  return (
    <ul data-testid={testId}>
      {items.map((item) => (
        <FindingRow key={item.key} item={item} buildings={buildings} {...decide} />
      ))}
    </ul>
  )
}

function FindingRow({
  item,
  buildings,
  ...decide
}: Decide & { item: Suggestion; buildings: readonly IntakeBuilding[] | null }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const label = shortLabel(item.label)
  const { buildingId } = item
  const building =
    buildings && buildingId
      ? (buildings.find((candidate) => candidate.id === buildingId)?.name ??
        t('findings.building', { number: buildingNumber(buildingId) }))
      : null
  return (
    <li className={ROW} data-testid={`profile-finding-${item.key}`} data-state={item.state}>
      <span className="min-w-0">
        <span className="text-muted-foreground block truncate text-sm" title={item.label}>
          {label}
          {building && ` · ${building}`}
        </span>
        <span className="block break-words text-[15px] font-medium leading-snug">{item.display}</span>
      </span>
      <span className="flex min-w-0 max-w-[min(17rem,48vw)] flex-col items-end gap-0.5">
        <SourcePeek evidence={item.evidence} label={label} enteredBy={item.confirmedBy} />
        <RowAction item={item} label={label} {...decide} />
      </span>
    </li>
  )
}

function BuildingHeading({ count, children }: { count: number; children: string }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  return (
    <div className="border-border bg-desk/60 flex min-h-9 items-center justify-between gap-3 border-t px-[18px]">
      <SectionLabel as="h3">{children}</SectionLabel>
      <span className="text-muted-foreground text-[13px] tabular-nums">{t('findings.valueCount', { count })}</span>
    </div>
  )
}

function ConfirmedMark({ item }: { item: Suggestion }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const by = item.confirmedBy
  const text = by?.you ? t('findings.confirmedByYou') : by?.name ? t('findings.confirmedBy', { name: by.name }) : t('findings.confirmed')
  return (
    <span className="flex min-h-6 min-w-0 items-center gap-1.5 text-[13px]" title={text}>
      <Check className="text-success size-3 shrink-0" strokeWidth={3} aria-hidden />
      <span className={cn('text-muted-foreground truncate', wasEntered(item) && 'sr-only')}>{text}</span>
    </span>
  )
}

function RowAction({ item, label, canDecide, busy, onDecide }: Decide & { item: Suggestion; label: string }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const [dismissing, dismiss] = usePressed()
  if (item.state === 'confirmed') return <ConfirmedMark item={item} />
  if (!canDecide) {
    return <span className="text-muted-foreground flex min-h-6 items-center text-[13px]">{t('findings.suggestion')}</span>
  }
  return (
    <span className="-mr-1.5 flex items-center">
      <EditValue item={item} label={label} busy={busy} onDecide={onDecide} />
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="text-muted-foreground size-6 pointer-coarse:size-11"
        aria-disabled={busy || dismissing || undefined}
        aria-busy={dismissing || undefined}
        aria-label={t('findings.dismissAria', { value: item.display, label })}
        title={t('findings.dismiss')}
        onClick={() => {
          if (busy || dismissing) return
          dismiss(() => onDecide([{ key: item.key, action: 'dismiss' }]))
        }}
      >
        <X aria-hidden />
      </Button>
    </span>
  )
}
