'use client'

import type { JSX } from 'react'
import { Check, ChevronRight, Crosshair, Info, Minus, UserCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { cn } from '@/lib/utils'
import { byReading, ruleName, sentences } from '../lib/rule-reading'
import { isOpenStanding, type RuleStanding } from '../lib/rule-standing'
import { Confirmation } from './ifc-compliance-confirmation'

const VISIBLE_ELEMENTS = 6

type Verdict = BimRuleResultWithConfirmation['failures'][number]
type ShowElements = (globalIds: string[], status: 'fail' | 'info') => void

const QUIET_GLYPHS = { hint: Info, confirmed: UserCheck, passing: Check, notApplicable: Minus, noElements: Minus } as const

export function RuleGlyph({ standing }: { standing: RuleStanding }): JSX.Element {
  if (standing === 'failing' || standing === 'undecidable') {
    return (
      <span
        aria-hidden
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full text-xs leading-none font-semibold',
          standing === 'failing' ? 'bg-destructive text-destructive-foreground' : 'border-[1.5px] border-foreground',
        )}
      >
        {standing === 'failing' ? '!' : '?'}
      </span>
    )
  }
  const Icon = QUIET_GLYPHS[standing]
  return (
    <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full border text-muted-foreground">
      <Icon className="size-3" />
    </span>
  )
}

export function RuleRow({
  rule,
  standing,
  startsOpen = false,
  onConfirm,
  onWithdraw,
  onShowElements,
}: {
  rule: BimRuleResultWithConfirmation
  standing: RuleStanding
  startsOpen?: boolean
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
  onShowElements: ShowElements
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const open = isOpenStanding(standing)
  const { requirement, subject } = ruleName(rule.titleDe)
  const checked = rule.passed + rule.failed + rule.undecidable
  const shown = [...rule.failures, ...rule.unknowns]
  return (
    <li>
      <Collapsible defaultOpen={startsOpen}>
        <CollapsibleTrigger
          data-rule={rule.ruleId}
          data-attr="model-check-rule"
          className={cn(
            'group -mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-control px-2 text-left text-sm hover:bg-hover active:bg-pressed pointer-coarse:min-h-11',
            open ? 'my-1 py-2' : 'py-1.5',
          )}
        >
          <RuleGlyph standing={standing} />
          <span className="min-w-0 flex-1">
            <span className={cn('block', open ? 'font-semibold' : 'text-muted-foreground')}>
              {open ? requirement : `${subject}: ${requirement}`}
            </span>
            {open && (
              <span className="block text-muted-foreground tabular-nums">
                {subject}
                {rule.failed > 0 && ` · ${t('compliance.count.failed', { count: rule.failed, total: checked })}`}
                {rule.undecidable > 0 && ` · ${t('compliance.count.undecidable', { count: rule.undecidable, total: checked })}`}
              </span>
            )}
            {!open && <span className={cn('block text-xs text-muted-foreground', standing === 'passing' && 'sr-only')}>{t(`compliance.standing.${standing}`)}</span>}
          </span>
          <ChevronRight
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-quick group-data-[state=open]:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3 pb-4 pl-8 text-sm">
            {rule.hint && <p className="text-muted-foreground">{rule.hint}</p>}
            {rule.notApplicableReason && !rule.applicable && <p className="text-xs text-muted-foreground">{sentences(rule.notApplicableReason)}</p>}
            {rule.applicable && (
              <>
                <Elements verdicts={rule.failures} total={rule.failed} status="fail" onShowElements={onShowElements} />
                <Elements verdicts={rule.unknowns} total={rule.undecidable} status="info" onShowElements={onShowElements} />
                {rule.undecidable > 0 && <ModelGaps gaps={rule.missing} />}
                {standing === 'passing' && <p className="tabular-nums text-muted-foreground">{t('compliance.count.passed', { count: rule.passed })}</p>}
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {t('compliance.required', { threshold: rule.thresholdDe })}
              <br />
              {rule.richtlinie}, Punkt {rule.clause}
            </p>
            <Confirmation rule={rule} onConfirm={onConfirm} onWithdraw={onWithdraw}>
              {shown.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-attr="model-check-show"
                  onClick={() => onShowElements(shown.map((verdict) => verdict.globalId), rule.failed > 0 ? 'fail' : 'info')}
                >
                  <Crosshair className="size-3.5" aria-hidden />
                  {t('compliance.showInModel')}
                </Button>
              )}
            </Confirmation>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

function Elements({
  verdicts,
  total,
  status,
  onShowElements,
}: {
  verdicts: readonly Verdict[]
  total: number
  status: 'fail' | 'info'
  onShowElements: ShowElements
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  if (total === 0) return null
  const shown = verdicts.slice(0, VISIBLE_ELEMENTS)
  const hidden = total - shown.length
  return (
    <div className="space-y-2">
      {byReading(shown).map(({ reading, members }) => (
        <div key={reading ?? 'measured'}>
          <ul>
            {members.map((verdict) => (
              <li key={verdict.globalId}>
                <button
                  type="button"
                  data-attr="model-check-element-show"
                  onClick={() => onShowElements([verdict.globalId], status)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-2 rounded-control px-2 py-1 text-left hover:bg-hover active:bg-pressed pointer-coarse:min-h-11 pointer-coarse:items-center"
                >
                  <span className="min-w-0 truncate font-medium">{verdict.name ?? verdict.globalId}</span>
                  {verdict.storeyName && <span className="shrink-0 text-xs text-muted-foreground">{verdict.storeyName}</span>}
                  {verdict.measured && (
                    <span className={cn('ml-auto shrink-0 font-medium tabular-nums', status === 'fail' && 'text-destructive')}>{verdict.measured}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {reading && <p className="text-xs leading-relaxed text-muted-foreground">{reading}</p>}
        </div>
      ))}
      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {hidden === 1 ? t('compliance.moreOne') : t('compliance.more', { count: hidden })}
        </p>
      )}
    </div>
  )
}

function ModelGaps({ gaps }: { gaps: BimRuleResultWithConfirmation['missing'] }): JSX.Element | null {
  const t = useTranslations(bimCopy)
  if (gaps.length === 0) return null
  return (
    <div className="space-y-1 rounded-control bg-surface-sunken p-3">
      <h4 className="text-xs text-muted-foreground">{t('compliance.shoppingList.title')}</h4>
      <ul className="space-y-1">
        {gaps.map((gap) => (
          <li key={gap.path}>
            <code className="text-xs break-all">{gap.path}</code>
          </li>
        ))}
      </ul>
    </div>
  )
}
