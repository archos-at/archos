'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { rulesWithOpenWork } from '@/lib/bim/rules'
import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { groupRules, isOpenStanding, RULE_STANDINGS } from '../lib/rule-standing'
import type { BimRuleFactKey } from '../hooks/use-bim-model'
import { RuleRow } from './ifc-compliance-rule'

export interface IfcCompliancePanelProps {
  rules: BimRuleResultWithConfirmation[] | null
  isLoading: boolean
  error: string | null
  truncated?: boolean
  onRetry?: () => void
  onShowElements: (globalIds: string[], status: 'fail' | 'info') => void
  missingFacts: BimRuleFactKey[]
  factsFailed?: boolean
  confirmationsFailed: boolean
  onRetryConfirmations: () => void
  onRetryFacts?: () => void
  askHref: string | null
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  bcfHref: string | null
}

const TOUCH_LINK = 'pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'

export function IfcCompliancePanel({
  rules,
  isLoading,
  error,
  truncated = false,
  onRetry,
  onShowElements,
  missingFacts,
  factsFailed = false,
  confirmationsFailed,
  onRetryConfirmations,
  onRetryFacts,
  askHref,
  onConfirm,
  onWithdraw,
  bcfHref,
}: IfcCompliancePanelProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const openWork = rules === null ? 0 : rulesWithOpenWork(rules).length
  const groups = groupRules(rules ?? [])
  const inOrder = RULE_STANDINGS.flatMap((standing) => groups[standing].map((rule) => ({ rule, standing })))
  const open = inOrder.filter(({ standing }) => isOpenStanding(standing))
  const settled = inOrder.filter(({ standing }) => !isOpenStanding(standing))
  const { root, follow } = useFocusFollowsRule(rules)

  const actions = {
    onShowElements,
    onConfirm:
      confirmationsFailed || !onConfirm
        ? undefined
        : (ruleId: string, note: string) => onConfirm(ruleId, note).then(() => follow(ruleId)),
    onWithdraw: onWithdraw && ((ruleId: string) => onWithdraw(ruleId).then(() => follow(ruleId))),
  }

  return (
    <section ref={root} aria-labelledby="bim-compliance-heading" className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h2 id="bim-compliance-heading" className="text-base font-semibold">
            {t('compliance.title')}
          </h2>
          {rules && <Tally groups={groups} />}
        </div>
        {bcfHref && openWork > 0 && (
          <Button asChild variant="secondary" size="sm" data-attr="model-check-export-bcf">
            {/* `download` without a value: the filename comes from the
                response's Content-Disposition, which is the only place that
                knows which revision was exported. */}
            <a href={bcfHref} download title={t('compliance.export.hint')} aria-label={t('compliance.export.action')}>
              <Download className="size-3.5" aria-hidden="true" />
              BCF
            </a>
          </Button>
        )}
      </div>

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

      {/* Above the rules on purpose: it invalidates every number in them. */}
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
      {factsFailed && (
        <p className="bg-warning-subtle text-warning flex flex-wrap items-center gap-2 rounded-md p-2 text-xs">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('compliance.factsFailed')}</span>
          {onRetryFacts && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={onRetryFacts}
            >
              {t('loadFailed.action')}
            </Button>
          )}
        </p>
      )}

      {missingFacts.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-control bg-surface-sunken py-2 pr-2 pl-3 text-sm" data-testid="model-check-missing-facts">
          <p>
            {t('compliance.missingFacts', {
              facts: missingFacts.map((key) => t(`compliance.factName.${key}`)).join(', '),
            })}
          </p>
          {askHref && (
            <Button asChild variant="secondary" size="sm">
              <Link href={askHref} aria-label={t('compliance.setFacts')}>
                {t('compliance.setFactsShort')}
              </Link>
            </Button>
          )}
        </div>
      )}

      {open.length > 0 && (
        <ul className="divide-y border-t" data-testid="model-check-open">
          {open.map(({ rule, standing }, index) => (
            <RuleRow key={rule.ruleId} rule={rule} standing={standing} startsOpen={index === 0} {...actions} />
          ))}
        </ul>
      )}
      {settled.length > 0 && (
        <ul className="border-t pt-2" data-testid="model-check-settled">
          {settled.map(({ rule, standing }) => (
            <RuleRow key={rule.ruleId} rule={rule} standing={standing} {...actions} />
          ))}
        </ul>
      )}
      {rules && (
        <div className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
          <p>{t('compliance.description')}</p>
          <Collapsible>
            <CollapsibleTrigger data-attr="model-check-scope" className={`rounded-inline underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${TOUCH_LINK}`}>
              {t('compliance.scopeQuestion')}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <p className="pt-1">{t('compliance.scope')}</p>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </section>
  )
}

const TALLIED = [
  ['open', ['failing', 'undecidable']],
  ['hint', ['hint']],
  ['confirmed', ['confirmed']],
  ['passing', ['passing']],
  ['unchecked', ['notApplicable', 'noElements']],
] as const

function Tally({ groups }: { groups: ReturnType<typeof groupRules> }): JSX.Element {
  const t = useTranslations(bimCopy)
  const parts = TALLIED.map(([key, standings]) => ({ key, count: standings.reduce((sum, standing) => sum + groups[standing].length, 0) }))
  return (
    <p className="text-sm tabular-nums text-muted-foreground" data-testid="model-check-tally">
      {parts
        .filter(({ count }) => count > 0)
        .map(({ key, count }) => t(`compliance.tally.${key}`, { count }))
        .join(' · ')}
    </p>
  )
}

/** A rule signed off or reopened moves to the other list; the focus goes to where it now stands instead of being lost. */
function useFocusFollowsRule(rules: BimRuleResultWithConfirmation[] | null) {
  const root = useRef<HTMLElement>(null)
  const [moved, setMoved] = useState<string | null>(null)
  useEffect(() => {
    if (moved === null || !root.current) return
    const focused = document.activeElement
    if (focused && focused !== document.body) return
    root.current.querySelector<HTMLElement>(`[data-rule="${CSS.escape(moved)}"]`)?.focus()
    setMoved(null)
  }, [moved, rules])
  return { root, follow: setMoved }
}
