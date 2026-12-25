'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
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
import { checkFindings } from '../lib/check-stage'
import { NO_STAGE, type CheckStage } from '../hooks/use-model-check'
import { CheckWalk } from './check-walk'
import { RuleRow, sourceOf } from './ifc-compliance-rule'

export interface IfcCompliancePanelProps {
  rules: BimRuleResultWithConfirmation[] | null
  isLoading: boolean
  error: string | null
  truncated?: boolean
  onRetry?: () => void
  /** The check is what stands beside the model now, so the model follows it. */
  shown?: boolean
  check?: CheckStage
  onAsk?: (() => void) | null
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
  shown = true,
  check = NO_STAGE,
  onAsk = null,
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
  const [wanted, setWanted] = useState<string | null | undefined>(undefined)
  const openRule = wanted === undefined ? (open[0]?.rule.ruleId ?? null) : wanted
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the open requirements change with the rules alone
  const findings = useMemo(() => checkFindings(open.map(({ rule }) => rule), { source: sourceOf, required: (rule) => t('compliance.required', { threshold: rule.thresholdDe }), undecidable: t('compliance.walk.missing') }), [rules])

  const showRef = useRef(check.show)
  showRef.current = check.show
  const turnTo = (ruleId: string | null, globalId: string | null): void => {
    setWanted(ruleId)
    check.show(findings.filter((finding) => finding.ruleId === ruleId), globalId)
  }
  const ready = shown && rules !== null
  useEffect(() => {
    if (ready) showRef.current(findings.filter((finding) => finding.ruleId === openRule), null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the model turns to the check when it opens; after that a person turns it
  }, [ready])

  const row = ({ rule, standing }: (typeof inOrder)[number]): JSX.Element => (
    <RuleRow
      key={rule.ruleId}
      rule={rule}
      standing={standing}
      open={rule.ruleId === openRule}
      onOpenChange={(next) => turnTo(next ? rule.ruleId : null, null)}
      findings={findings.filter(({ ruleId }) => ruleId === rule.ruleId)}
      check={check}
      onChoose={(globalId) => turnTo(rule.ruleId, globalId)}
      {...actions}
    />
  )

  const actions = {
    onConfirm:
      confirmationsFailed || !onConfirm
        ? undefined
        : (ruleId: string, note: string) => onConfirm(ruleId, note).then(() => follow(ruleId)),
    onWithdraw: onWithdraw && ((ruleId: string) => onWithdraw(ruleId).then(() => follow(ruleId))),
  }

  return (
    <section ref={root} aria-labelledby="bim-compliance-heading" className="flex min-h-0 flex-1 flex-col">
      <h2 id="bim-compliance-heading" className="sr-only">
        {t('compliance.title')}
      </h2>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
      <div className="flex min-h-9 items-center justify-between gap-3">
        {rules && <Tally groups={groups} />}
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
          {open.map(row)}
        </ul>
      )}
      {settled.length > 0 && (
        <ul className="border-t pt-2" data-testid="model-check-settled">
          {settled.map(row)}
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
      </div>
      {findings.length > 0 && <CheckWalk findings={findings} check={check} onGo={(finding) => turnTo(finding.ruleId, finding.globalId)} onAsk={onAsk} />}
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
        .map(({ key, count }) => t(`compliance.tally.${key === 'open' && count === 1 ? 'openOne' : key}`, { count }))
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
