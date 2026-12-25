'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  HelpCircle,
  Info,
  MinusCircle,
  ShieldCheck,
  UserCheck,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { rulesWithOpenWork } from '@/lib/bim/rules'
import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { groupRules, type RuleStanding } from '../lib/rule-standing'
import type { BimRuleFactKey } from '../hooks/use-bim-model'
import { Confirmation } from './ifc-compliance-confirmation'

export interface IfcCompliancePanelProps {
  rules: BimRuleResultWithConfirmation[] | null
  shoppingList: Array<{ path: string; elements: number; rules: string[] }> | null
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

const VISIBLE_ROWS = 6

/** In reading order: what needs the architect stands open, what is settled folds to its count. */
const STANDINGS: ReadonlyArray<{ standing: RuleStanding; Icon: LucideIcon; tone: string; folded: boolean }> = [
  { standing: 'failing', Icon: AlertTriangle, tone: 'text-destructive', folded: false },
  { standing: 'undecidable', Icon: HelpCircle, tone: 'text-warning', folded: false },
  { standing: 'hint', Icon: Info, tone: 'text-muted-foreground', folded: false },
  { standing: 'confirmed', Icon: UserCheck, tone: 'text-success', folded: true },
  { standing: 'passing', Icon: CheckCircle2, tone: 'text-success', folded: true },
  { standing: 'notApplicable', Icon: MinusCircle, tone: 'text-muted-foreground', folded: true },
  { standing: 'noElements', Icon: MinusCircle, tone: 'text-muted-foreground', folded: true },
]

const TOUCH_LINK = 'pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'

export function IfcCompliancePanel({
  rules,
  shoppingList,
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
  const gapsOf = openGaps(shoppingList ?? [], groups)
  const { root, follow } = useFocusFollowsRule(rules)

  return (
    <section ref={root} aria-labelledby="bim-compliance-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bim-compliance-heading" className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
          {t('compliance.title')}
        </h2>
        {bcfHref && openWork > 0 && (
          <Button asChild variant="secondary" size="sm" data-attr="model-check-export-bcf">
            {/* `download` without a value: the filename comes from the
                response's Content-Disposition, which is the only place that
                knows which revision was exported. */}
            <a href={bcfHref} download title={t('compliance.export.hint')}>
              <Download className="size-3.5" aria-hidden="true" />
              {t('compliance.export.action')}
            </a>
          </Button>
        )}
      </div>
      {rules && <p className="text-xs text-muted-foreground">{t('compliance.description')}</p>}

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

      {/* Above the groups on purpose: it invalidates every number in them. */}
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
        <p className="flex items-start gap-2 rounded-md bg-warning-subtle p-2 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {t('compliance.missingFacts', {
              facts: missingFacts.map((key) => t(`compliance.factName.${key}`)).join(', '),
            })}{' '}
            {askHref && (
              <Link href={askHref} className={`underline underline-offset-2 ${TOUCH_LINK}`}>
                {t('compliance.setFacts')}
              </Link>
            )}
          </span>
        </p>
      )}

      {STANDINGS.map(({ standing, Icon, tone, folded }) => {
        const members = groups[standing]
        if (members.length === 0) return null
        const gaps = gapsOf[standing] ?? []
        return (
          <RuleGroup
            key={standing}
            standing={standing}
            title={t(`compliance.group.${standing}`)}
            count={members.length}
            Icon={Icon}
            tone={tone}
            folded={folded}
          >
            {standing === 'undecidable' && (
              <p className="text-xs text-muted-foreground">{t('compliance.undecidableMeans')}</p>
            )}
            {gaps.length > 0 && <ModelGaps gaps={gaps} />}
            <ul className="divide-y">
              {members.map((rule) => (
                <RuleRow
                  key={rule.ruleId}
                  rule={rule}
                  onConfirm={
                    confirmationsFailed || !onConfirm
                      ? undefined
                      : (ruleId, note) => onConfirm(ruleId, note).then(() => follow(ruleId))
                  }
                  onWithdraw={onWithdraw && ((ruleId) => onWithdraw(ruleId).then(() => follow(ruleId)))}
                  onShowElements={onShowElements}
                />
              ))}
            </ul>
          </RuleGroup>
        )
      })}
    </section>
  )
}

type ModelGap = NonNullable<IfcCompliancePanelProps['shoppingList']>[number]

/** What the model lacks, once each, under the open group that waits on it; a gap only settled rules had is no work. */
function openGaps(gaps: readonly ModelGap[], groups: ReturnType<typeof groupRules>): Partial<Record<RuleStanding, ModelGap[]>> {
  const waits = (standing: RuleStanding, gap: ModelGap): boolean =>
    groups[standing].some((rule) => gap.rules.includes(rule.ruleId))
  return {
    undecidable: gaps.filter((gap) => waits('undecidable', gap)),
    failing: gaps.filter((gap) => waits('failing', gap) && !waits('undecidable', gap)),
  }
}

/** A rule signed off or reopened changes its group; the focus goes to where it now stands instead of being lost. */
function useFocusFollowsRule(rules: BimRuleResultWithConfirmation[] | null) {
  const root = useRef<HTMLElement>(null)
  const [moved, setMoved] = useState<string | null>(null)
  useEffect(() => {
    if (moved === null || !root.current) return
    const focused = document.activeElement
    if (focused && focused !== document.body) return
    const groupOf = groupRules(rules ?? [])
    const now = STANDINGS.find(({ standing }) => groupOf[standing].some((rule) => rule.ruleId === moved))
    if (now) root.current.querySelector<HTMLElement>(`[data-rule-group="${now.standing}"]`)?.focus()
    setMoved(null)
  }, [moved, rules])
  return { root, follow: setMoved }
}

function RuleGroup({
  standing,
  title,
  count,
  Icon,
  tone,
  folded,
  children,
}: {
  standing: RuleStanding
  title: string
  count: number
  Icon: LucideIcon
  tone: string
  folded: boolean
  children: ReactNode
}): JSX.Element {
  const face = (
    <>
      <Icon className={`size-4 shrink-0 ${tone}`} aria-hidden="true" />
      <span>{title}</span>
      <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
    </>
  )
  if (!folded) {
    return (
      <section className="space-y-2">
        <h3 data-rule-group={standing} tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold">
          {face}
        </h3>
        {children}
      </section>
    )
  }
  return (
    <Collapsible>
      <h3>
        <CollapsibleTrigger
          data-rule-group={standing}
          data-attr="model-check-group"
          className="group flex min-h-8 w-full items-center gap-2 rounded-control text-left text-sm font-semibold hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          {face}
          <ChevronRight
            className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-quick group-data-[state=open]:rotate-90 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

function ModelGaps({ gaps }: { gaps: readonly ModelGap[] }): JSX.Element {
  const t = useTranslations(bimCopy)
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-medium">{t('compliance.shoppingList.title')}</h4>
      <ul className="space-y-1 text-xs">
        {gaps.slice(0, 8).map((entry) => (
          <li key={entry.path} className="flex flex-wrap items-baseline gap-x-2">
            <code className="rounded bg-muted px-1 py-0.5 break-all">{entry.path}</code>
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
  )
}

function RuleRow({
  rule,
  onConfirm,
  onWithdraw,
  onShowElements,
}: {
  rule: BimRuleResultWithConfirmation
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  onShowElements: (globalIds: string[], status: 'fail' | 'info') => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  return (
    <li className="space-y-1 py-3">
      <p className="text-sm font-medium">
        {rule.titleDe}{' '}
        <span className="font-normal text-muted-foreground">
          ({rule.richtlinie}, Punkt {rule.clause})
        </span>
      </p>
      {/* The threshold, always — the architect checks the rule, not only
          the verdict. */}
      <p className="text-xs text-muted-foreground">{rule.thresholdDe}</p>
      {rule.hint && <p className="text-xs text-muted-foreground">{rule.hint}</p>}
      {!rule.applicable && <p className="text-xs text-muted-foreground">{rule.notApplicableReason}</p>}

      {rule.applicable && (
        <>
          <VerdictList
            heading={t('compliance.count.failed', { count: rule.failed })}
            verdicts={rule.failures}
            total={rule.failed}
            status="fail"
            tone="text-destructive"
            onShowElements={onShowElements}
          />
          <VerdictList
            heading={t('compliance.count.undecidable', { count: rule.undecidable })}
            verdicts={rule.unknowns}
            total={rule.undecidable}
            status="info"
            tone="text-warning"
            onShowElements={onShowElements}
          />
          {rule.passed > 0 && (
            <p className="text-xs tabular-nums text-muted-foreground">{t('compliance.count.passed', { count: rule.passed })}</p>
          )}
          {rule.truncated && <p className="text-xs text-muted-foreground">{t('compliance.truncated')}</p>}
        </>
      )}

      <Confirmation rule={rule} onConfirm={onConfirm} onWithdraw={onWithdraw} />
    </li>
  )
}

function VerdictList({
  heading,
  verdicts,
  total,
  status,
  tone,
  onShowElements,
}: {
  heading: string
  verdicts: BimRuleResultWithConfirmation['failures']
  total: number
  status: 'fail' | 'info'
  tone: string
  onShowElements: (globalIds: string[], status: 'fail' | 'info') => void
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  if (total === 0) return null
  const shown = verdicts.slice(0, VISIBLE_ROWS)

  const show = (globalIds: string[], children: ReactNode, className: string) => (
    <button type="button" onClick={() => onShowElements(globalIds, status)} className={className}>
      {children}
    </button>
  )

  return (
    <div className="mt-1 space-y-0.5">
      <p className={`text-xs font-medium tabular-nums ${tone}`}>
        {heading}{' '}
        {verdicts.length > 0 &&
          show(
            verdicts.map((verdict) => verdict.globalId),
            t('compliance.showInModel'),
            `ml-1 font-normal text-foreground underline underline-offset-2 ${TOUCH_LINK}`
          )}
      </p>
      <ul className="space-y-0.5">
        {shown.map((verdict) => (
          <li
            key={verdict.globalId}
            className="text-xs text-muted-foreground pointer-coarse:flex pointer-coarse:flex-wrap pointer-coarse:items-center pointer-coarse:pb-2"
          >
            {show(
              [verdict.globalId],
              verdict.name ?? verdict.globalId,
              `underline underline-offset-2 ${TOUCH_LINK}`
            )}
            {/* On a finger the name is a row of its own and what follows reads as
                its caption beneath, so the separators that joined them in one
                line of text go with the line. */}
            <span className="pointer-coarse:basis-full">
              <span className="pointer-coarse:hidden">{verdict.storeyName ? ' · ' : ' — '}</span>
              {verdict.storeyName}
              {verdict.storeyName ? ' — ' : ''}
              {verdict.reading}
            </span>
          </li>
        ))}
      </ul>
      {total > shown.length && (
        <p className="text-xs text-muted-foreground">
          {total - shown.length === 1
            ? t('compliance.moreOne')
            : t('compliance.more', { count: total - shown.length })}
        </p>
      )}
    </div>
  )
}
