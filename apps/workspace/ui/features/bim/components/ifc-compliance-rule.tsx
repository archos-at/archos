'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Info, Minus, UserCheck } from 'lucide-react'
import { prefersReducedMotion } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { CommentPin } from '@/components/ui/comment-pin'
import { PlaceDot } from '@/components/ui/place-dot'
import { markInk } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { cn } from '@/lib/utils'
import type { CheckStage } from '../hooks/use-model-check'
import type { CheckFinding } from '../lib/check-stage'
import { byReading, ruleName, sentences } from '../lib/rule-reading'
import { isOpenStanding, type RuleStanding } from '../lib/rule-standing'
import { ShowLink } from './show-in-program'
import { Confirmation } from './ifc-compliance-confirmation'

const VISIBLE_ELEMENTS = 6

type Verdict = BimRuleResultWithConfirmation['failures'][number]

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

export const sourceOf = (rule: BimRuleResultWithConfirmation): string => `${rule.richtlinie}, Punkt\u00a0${rule.clause}`

export function RuleRow({
  rule,
  standing,
  open: unfolded,
  onOpenChange,
  findings,
  check,
  onChoose,
  onConfirm,
  onWithdraw,
}: {
  rule: BimRuleResultWithConfirmation
  standing: RuleStanding
  open: boolean
  onOpenChange: (open: boolean) => void
  findings: readonly CheckFinding[]
  check: CheckStage
  onChoose: (globalId: string) => void
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const open = isOpenStanding(standing)
  const { requirement, subject } = ruleName(rule.titleDe)
  const checked = rule.passed + rule.failed + rule.undecidable
  const elements = { findings, check, onChoose }
  return (
    <li>
      <Collapsible open={unfolded} onOpenChange={onOpenChange}>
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
                <Elements verdicts={rule.failures} total={rule.failed} status="fail" {...elements} />
                <Elements verdicts={rule.unknowns} total={rule.undecidable} status="info" {...elements} />
                {rule.undecidable > 0 && <ModelGaps gaps={rule.missing} />}
                {standing === 'passing' && <p className="tabular-nums text-muted-foreground">{t('compliance.count.passed', { count: rule.passed })}</p>}
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {t('compliance.required', { threshold: rule.thresholdDe })}
              <br />
              {sourceOf(rule)}{' '}
              <ShowLink globalIds={findings.map(({ globalId }) => globalId)} className="underline underline-offset-2 pointer-coarse:min-h-11" />
            </p>
            <Confirmation rule={rule} onConfirm={onConfirm} onWithdraw={onWithdraw} />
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
  findings,
  check,
  onChoose,
}: {
  verdicts: readonly Verdict[]
  total: number
  status: 'fail' | 'info'
  findings: readonly CheckFinding[]
  check: CheckStage
  onChoose: (globalId: string) => void
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const [all, setAll] = useState(false)
  if (total === 0) return null
  const chosenAt = verdicts.findIndex(({ globalId }) => globalId === check.active?.globalId)
  const listed = all || chosenAt >= VISIBLE_ELEMENTS ? verdicts : verdicts.slice(0, VISIBLE_ELEMENTS)
  const folded = verdicts.length - listed.length
  const unread = total - verdicts.length
  return (
    <div className="space-y-2">
      {byReading(listed).map(({ reading, members }) => (
        <div key={reading ?? 'measured'}>
          <ul>
            {members.map((verdict) => {
              const finding = findings.find(({ globalId }) => globalId === verdict.globalId)
              return (
                <ElementRow
                  key={verdict.globalId}
                  verdict={verdict}
                  number={finding?.number ?? null}
                  failing={status === 'fail'}
                  check={check}
                  onChoose={onChoose}
                />
              )
            })}
          </ul>
          {reading && <p className="pl-8 text-xs leading-relaxed text-muted-foreground">{reading}</p>}
        </div>
      ))}
      {folded > 0 && (
        <Button type="button" size="sm" variant="ghost" className="ml-5 text-muted-foreground" data-attr="model-check-more" onClick={() => setAll(true)}>
          {folded === 1 ? t('compliance.moreOne') : t('compliance.more', { count: folded })}
        </Button>
      )}
      {folded === 0 && unread > 0 && (
        <p className="pl-8 text-xs text-muted-foreground">{unread === 1 ? t('compliance.moreOne') : t('compliance.more', { count: unread })}</p>
      )}
    </div>
  )
}

function ElementRow({
  verdict,
  number,
  failing,
  check,
  onChoose,
}: {
  verdict: Verdict
  number: number | null
  failing: boolean
  check: CheckStage
  onChoose: (globalId: string) => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const row = useRef<HTMLLIElement>(null)
  const chosen = check.active?.globalId === verdict.globalId
  const note = check.noted.get(verdict.globalId)
  useEffect(() => {
    if (chosen) row.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [chosen])
  return (
    <li ref={row} className="flex scroll-my-10 items-center">
      <button
        type="button"
        aria-pressed={chosen}
        data-attr="model-check-element-show"
        onClick={() => onChoose(verdict.globalId)}
        onPointerEnter={() => check.point(verdict.globalId)}
        onPointerLeave={() => check.point(null)}
        className={cn(
          'duration-quick flex min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-1.5 text-left transition-colors active:bg-pressed pointer-coarse:min-h-11',
          chosen ? 'bg-selected' : check.pointed === verdict.globalId && 'bg-hover',
        )}
      >
        {number !== null && <PlaceDot mark={number} quiet={!failing} />}
        <span className="min-w-0 flex-1 truncate font-medium">{verdict.name ?? verdict.globalId}</span>
        {note && (
          <>
            <CommentPin as="span" color={markInk(note)} className="h-5 min-w-5" />
            <span className="sr-only">{t('marks.pin', { number: note.number })}</span>
          </>
        )}
        {verdict.storeyName && <span className="shrink-0 text-xs text-muted-foreground">{verdict.storeyName}</span>}
        {verdict.measured && (
          <span className={cn('min-w-12 shrink-0 text-right font-medium tabular-nums', failing && 'text-destructive')}>{verdict.measured}</span>
        )}
      </button>
    </li>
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
