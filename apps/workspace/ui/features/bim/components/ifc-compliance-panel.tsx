'use client'

import { useState, type JSX } from 'react'
import { AlertTriangle, Download, Ruler, Wrench } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { bothEnds, hasElements, hasGaps, storeysOf, type BimMissingTotal } from '@/lib/bim/reading-summary'
import type { BimReadingGroup, BimUnreadElement } from '@/lib/bim/reading-types'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import { ShowLink } from './show-in-program'
import { Confirmation } from './ifc-compliance-confirmation'

export interface IfcCompliancePanelProps {
  rules: BimConfirmedReadings[] | null
  shoppingList: BimMissingTotal[] | null
  isLoading: boolean
  error: string | null
  truncated?: boolean
  onRetry?: () => void
  onShowElements: (globalIds: string[]) => void
  confirmationsFailed: boolean
  onRetryConfirmations: () => void
  askHref: string | null
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  bcfHref: string | null
}

const VISIBLE_ROWS = 6

const TOUCH_LINK = 'pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'

export function IfcCompliancePanel({
  rules,
  shoppingList,
  isLoading,
  error,
  truncated = false,
  onRetry,
  onShowElements,
  confirmationsFailed,
  onRetryConfirmations,
  askHref,
  onConfirm,
  onWithdraw,
  bcfHref,
}: IfcCompliancePanelProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const gaps = rules === null ? 0 : rules.filter(hasGaps).length

  return (
    <section aria-labelledby="bim-compliance-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bim-compliance-heading" className="flex items-center gap-2 text-sm font-medium">
          <Ruler className="size-4 text-muted-foreground" aria-hidden="true" />
          {t('compliance.title')}
        </h2>
        {bcfHref && gaps > 0 && (
          <Button asChild variant="secondary" size="sm" data-attr="model-check-export-bcf">
            {/* `download` without a value: the filename comes from the
                response's Content-Disposition, which is the only place that
                knows which revision was exported. */}
            <a href={bcfHref} download>
              <Download className="size-3.5" aria-hidden="true" />
              {gaps === 1
                ? t('compliance.export.actionOne')
                : t('compliance.export.action', { count: gaps })}
            </a>
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('compliance.description')}</p>
      {askHref && (
        <Button asChild size="sm" data-attr="model-check-ask">
          <Link href={askHref}>{t('compliance.ask')}</Link>
        </Button>
      )}
      {bcfHref && gaps > 0 && (
        <p className="text-xs text-muted-foreground">{t('compliance.export.hint')}</p>
      )}

      {isLoading && <Spinner className="size-4" />}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-destructive text-sm">{t('compliance.failed')}</p>
          {onRetry && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={onRetry}
            >
              {t('loadFailed.action')}
            </Button>
          )}
        </div>
      )}

      {/* Above the badges on purpose: it invalidates every number in them. */}
      {truncated && (
        <p className="flex items-start gap-2 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('compliance.truncatedModel')}</span>
        </p>
      )}

      {confirmationsFailed && (
        <p className="bg-warning-subtle text-warning flex flex-wrap items-center gap-2 rounded-md p-2 text-xs">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('compliance.confirmed.readFailed')}</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            data-attr="model-check-confirmations-retry"
            onClick={onRetryConfirmations}
          >
            {t('loadFailed.action')}
          </Button>
        </p>
      )}
      {shoppingList && shoppingList.length > 0 && (
        <div className="rounded-lg border p-3">
          <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
            <Wrench className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {t('compliance.shoppingList.title')}
          </h3>
          <p className="mb-2 text-xs text-muted-foreground">
            {t('compliance.shoppingList.description')}
          </p>
          <ul className="space-y-1 text-sm">
            {shoppingList.slice(0, 8).map((entry) => (
              <li key={entry.path} className="flex flex-wrap items-baseline gap-x-2">
                <code className="rounded bg-muted px-1 py-0.5 text-xs">{entry.path}</code>
                <span className="text-muted-foreground">
                  {/* One sibling key per counted string — the translator
                      substitutes tokens and does not select plurals, and a
                      property missing from exactly one element is common. */}
                  {entry.elements === 1
                    ? t('compliance.shoppingList.countOne')
                    : t('compliance.shoppingList.count', { count: entry.elements })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rules && (
        <ul className="space-y-2">
          {rules.map((rule) => (
            <RuleRow
              key={rule.ruleId}
              rule={rule}
              onConfirm={confirmationsFailed ? undefined : onConfirm}
              onWithdraw={onWithdraw}
              onShowElements={onShowElements}
            />
          ))}
        </ul>
      )}

      {rules && (
        <p className="text-xs text-muted-foreground">{t('compliance.disclaimer')}</p>
      )}
    </section>
  )
}

function RuleRow({
  rule,
  onConfirm,
  onWithdraw,
  onShowElements,
}: {
  rule: BimConfirmedReadings
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  onShowElements: (globalIds: string[]) => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  return (
    <li className="space-y-1 rounded-lg border p-3">
      <p className="text-sm font-medium">{rule.titleDe}</p>
      {!hasElements(rule) ? (
        <p className="text-xs text-muted-foreground">{t('compliance.noElements')}</p>
      ) : (
        <>
          <ReadingList readings={rule.readings} onShowElements={onShowElements} />
          <Unread unknowns={rule.unknowns} total={rule.unread} onShowElements={onShowElements} />
          {rule.truncated && <p className="text-xs text-muted-foreground">{t('compliance.truncated')}</p>}
        </>
      )}
      <Confirmation rule={rule} onConfirm={onConfirm} onWithdraw={onWithdraw} />
    </li>
  )
}

function ReadingList({
  readings,
  onShowElements,
}: {
  readings: readonly BimReadingGroup[]
  onShowElements: (globalIds: string[]) => void
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const [all, setAll] = useState(false)
  if (readings.length === 0) return null
  const { low, high } = bothEnds(readings, VISIBLE_ROWS)
  const shown = all ? readings : [...low, ...high]
  return (
    <>
      <ul className="space-y-1">
        {shown.map((group) => {
          const globalIds = group.elements.map((element) => element.globalId)
          const [only] = group.elements
          const where = [group.total === 1 ? only.name : t('compliance.elements', { count: group.total }), storeysOf(group)]
          return (
            <li key={group.reading} className="text-xs">
              <span className="tabular-nums">{group.reading}</span>{' '}
              <span className="text-muted-foreground">{where.filter(Boolean).join(' · ')}</span>{' '}
              <ShowElements globalIds={globalIds} onShowElements={onShowElements} />
            </li>
          )
        })}
      </ul>
      {readings.length > shown.length && (
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAll(true)}>
          {t('compliance.moreValues', { count: readings.length - shown.length })}
        </Button>
      )}
    </>
  )
}

function Unread({
  unknowns,
  total,
  onShowElements,
}: {
  unknowns: readonly BimUnreadElement[]
  total: number
  onShowElements: (globalIds: string[]) => void
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  if (total === 0) return null
  return (
    <p className="text-xs text-warning">
      {total === 1 ? t('compliance.unreadOne') : t('compliance.unread', { count: total })}{' '}
      <ShowElements globalIds={unknowns.map((element) => element.globalId)} onShowElements={onShowElements} />
    </p>
  )
}

function ShowElements({
  globalIds,
  onShowElements,
}: {
  globalIds: string[]
  onShowElements: (globalIds: string[]) => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const link = `text-muted-foreground underline underline-offset-2 ${TOUCH_LINK}`
  return (
    <>
      <button type="button" onClick={() => onShowElements(globalIds)} className={link}>
        {t('compliance.showInModel')}
      </button>{' '}
      <ShowLink globalIds={globalIds} className={link} />
    </>
  )
}
