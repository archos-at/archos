'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Info, Ruler, UserCheck } from 'lucide-react'
import { prefersReducedMotion } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { CommentPin } from '@/components/ui/comment-pin'
import { PlaceDot } from '@/components/ui/place-dot'
import { markInk } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { storeysOf } from '@/lib/bim/reading-summary'
import type { BimReadElement } from '@/lib/bim/reading-types'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'
import { cn } from '@/lib/utils'
import type { CheckStage } from '../hooks/use-model-check'
import { isDottedAtOnce, lineFindings, listedLines, nameOf, readingLines, topicName, valueRange, type CheckFinding, type ReadingLine } from '../lib/check-stage'
import type { JudgedGroup } from '../lib/judgement'
import type { BimHighlightStatus } from '../lib/model-index'
import { ShowLink } from './show-in-program'
import { Confirmation } from './ifc-compliance-confirmation'

const VISIBLE_ELEMENTS = 6

const ROW = 'duration-quick flex min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-1.5 text-left transition-colors active:bg-pressed pointer-coarse:min-h-11'

type Glyph = BimHighlightStatus | 'gaps' | 'confirmed' | 'measured'
const DRAWN = { info: Info, pass: Check, confirmed: UserCheck, measured: Ruler } as const

function TopicGlyph({ glyph }: { glyph: Glyph }): JSX.Element {
  if (glyph === 'fail' || glyph === 'warning' || glyph === 'gaps') {
    return (
      <span
        aria-hidden
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full text-xs leading-none font-semibold',
          glyph === 'fail' ? 'bg-destructive text-destructive-foreground' : 'border-[1.5px] border-foreground',
        )}
      >
        {glyph === 'fail' ? '!' : '?'}
      </span>
    )
  }
  const Icon = DRAWN[glyph]
  return (
    <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full border text-muted-foreground">
      <Icon className="size-3" />
    </span>
  )
}

function Topic({
  id,
  glyph,
  title,
  about,
  open,
  onOpenChange,
  children,
}: {
  id: string
  glyph: Glyph
  title: string
  about: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}): JSX.Element {
  return (
    <li>
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger
          data-topic={id}
          data-attr="model-check-topic"
          className="group -mx-2 my-1 flex w-[calc(100%+1rem)] items-start gap-3 rounded-control px-2 py-2 text-left text-sm hover:bg-hover active:bg-pressed pointer-coarse:min-h-11"
        >
          <TopicGlyph glyph={glyph} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{title}</span>
            <span className="block text-muted-foreground tabular-nums">{about}</span>
          </span>
          <ChevronRight
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-quick group-data-[state=open]:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3 pb-4 pl-8 text-sm">{children}</div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

interface TopicProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  check: CheckStage
  onChoose: (globalId: string) => void
}

/** What the agent said about a set of elements, with each of them under it. */
export function JudgedRow({ group, findings, check, onChoose, ...row }: TopicProps & { group: JudgedGroup; findings: readonly CheckFinding[] }): JSX.Element {
  const t = useTranslations(bimCopy)
  const [all, setAll] = useState(false)
  const chosenAt = findings.findIndex(({ globalId }) => globalId === check.active?.globalId)
  const listed = all || chosenAt >= VISIBLE_ELEMENTS ? findings : findings.slice(0, VISIBLE_ELEMENTS)
  const folded = findings.length - listed.length
  const unnamed = group.total - findings.length
  const count = group.total === 1 ? t('compliance.elementsOne') : t('compliance.elements', { count: group.total })
  return (
    <Topic id={group.id} glyph={group.status} title={group.label} about={`${t(`compliance.verdict.${group.status}`)} · ${count}`} {...row}>
      <ul>
        {listed.map((finding) => (
          <ElementRow
            key={finding.globalId}
            element={finding}
            mark={<PlaceDot mark={finding.number} quiet={finding.status !== 'fail'} />}
            value={finding.value}
            failing={finding.status === 'fail'}
            check={check}
            onChoose={onChoose}
          />
        ))}
      </ul>
      {folded > 0 && (
        <Button type="button" size="sm" variant="ghost" className="ml-5 text-muted-foreground" data-attr="model-check-more" onClick={() => setAll(true)}>
          {folded === 1 ? t('compliance.moreOne') : t('compliance.more', { count: folded })}
        </Button>
      )}
      {folded === 0 && unnamed > 0 && (
        <p className="pl-8 text-xs text-muted-foreground">{unnamed === 1 ? t('compliance.moreOne') : t('compliance.more', { count: unnamed })}</p>
      )}
      <ShowInProgram elements={findings} />
    </Topic>
  )
}

/** What the model says about one subject: its values, smallest first, and what carries none. Never whether they suffice. */
export function SubjectRow({
  subject,
  check,
  onChoose,
  onConfirm,
  onWithdraw,
  ...row
}: TopicProps & {
  subject: BimConfirmedReadings
  onConfirm?: (ruleId: string, note: string) => Promise<void>
  onWithdraw?: (ruleId: string) => Promise<void>
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const [opened, setAll] = useState(false)
  const { subject: about, read } = topicName(subject.titleDe)
  const lines = readingLines(subject)
  const { low, between, high } = listedLines(lines)
  const isActiveFolded = check.active?.topic === subject.ruleId && ![...low, ...high].some(({ number }) => number === check.active?.number)
  const all = opened || isActiveFolded
  const isConfirmed = subject.confirmation !== null && !subject.confirmationStale
  const [first, last] = [subject.readings[0]?.value, subject.readings.at(-1)?.value]
  const [from, to] = first && last ? valueRange(first, last) : []
  const line = (entry: ReadingLine): JSX.Element => <LineRow key={entry.number} topic={subject.ruleId} line={entry} check={check} onChoose={onChoose} />
  return (
    <Topic
      id={subject.ruleId}
      glyph={isConfirmed ? 'confirmed' : subject.unread > 0 ? 'gaps' : 'measured'}
      title={about}
      about={[
        read,
        from && to && (first === last ? to : t('compliance.range', { first: from, last: to })),
        subject.unread > 0 && t('compliance.gaps', { count: subject.unread }),
        isConfirmed && t('compliance.signed'),
      ]
        .filter(Boolean)
        .join(' · ')}
      {...row}
    >
      <ul>
        {all ? lines.map(line) : low.map(line)}
        {!all && between > 0 && (
          <li>
            <Button type="button" size="sm" variant="ghost" className="ml-5 text-muted-foreground" data-attr="model-check-more" onClick={() => setAll(true)}>
              {t('compliance.moreValues', { count: between })}
            </Button>
          </li>
        )}
        {!all && high.map(line)}
      </ul>
      {subject.missing.length > 0 && (
        <div className="space-y-1 rounded-control bg-surface-sunken p-3">
          <h4 className="text-xs text-muted-foreground">{t('compliance.shoppingList.title')}</h4>
          <ul className="space-y-1">
            {subject.missing.map(({ path }) => (
              <li key={path}>
                <code className="text-xs break-all">{path}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ShowInProgram elements={lines.flatMap(({ elements }) => elements)} />
      <Confirmation rule={subject} onConfirm={onConfirm} onWithdraw={onWithdraw} />
    </Topic>
  )
}

const ShowInProgram = ({ elements }: { elements: readonly BimReadElement[] }): JSX.Element => (
  <ShowLink globalIds={elements.map(({ globalId }) => globalId)} className="block text-xs text-muted-foreground underline underline-offset-2 pointer-coarse:min-h-11" />
)

/** One value and what carries it: a single element by its name, several as a set that opens. */
function LineRow({ topic, line, check, onChoose }: { topic: string; line: ReadingLine; check: CheckStage; onChoose: (globalId: string) => void }): JSX.Element {
  const t = useTranslations(bimCopy)
  const [open, setOpen] = useState(false)
  const [only] = line.elements
  const value = line.value ?? t('compliance.walk.missing')
  const mark = <PlaceDot mark={line.number} quiet />
  if (line.total === 1) return <ElementRow element={only} mark={mark} value={value} check={check} onChoose={onChoose} />
  const holdsChosen = check.active?.topic === topic && line.elements.some(({ globalId }) => globalId === check.active?.globalId)
  const unfolded = open || holdsChosen
  const unnamed = line.total - line.elements.length
  return (
    <li>
      <button
        type="button"
        aria-expanded={unfolded}
        data-attr="model-check-value"
        className={cn(ROW, 'w-full hover:bg-hover')}
        onClick={() => {
          setOpen(!unfolded)
          check.show(lineFindings(topic, line, t('compliance.walk.missing'), true), null)
        }}
      >
        {isDottedAtOnce(line) || unfolded ? mark : <span className="size-5 shrink-0" />}
        <span className="shrink-0 font-medium">{t('compliance.elements', { count: line.total })}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">{storeysOf(line)}</span>
        <span className="min-w-12 shrink-0 text-right font-medium tabular-nums">{value}</span>
      </button>
      {unfolded && (
        <ul className="pl-8">
          {line.elements.map((element) => (
            <ElementRow key={element.globalId} element={element} mark={null} value={null} check={check} onChoose={onChoose} />
          ))}
          {unnamed > 0 && <li className="px-2 py-1.5 text-xs text-muted-foreground">{unnamed === 1 ? t('compliance.moreOne') : t('compliance.more', { count: unnamed })}</li>}
        </ul>
      )}
    </li>
  )
}

function ElementRow({
  element,
  mark,
  value,
  failing = false,
  check,
  onChoose,
}: {
  element: BimReadElement
  mark: ReactNode
  value: string | null
  failing?: boolean
  check: CheckStage
  onChoose: (globalId: string) => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const row = useRef<HTMLLIElement>(null)
  const chosen = check.active?.globalId === element.globalId
  const note = check.noted.get(element.globalId)
  useEffect(() => {
    if (chosen) row.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [chosen])
  return (
    <li ref={row} className="flex scroll-my-10 items-center">
      <button
        type="button"
        aria-pressed={chosen}
        data-attr="model-check-element-show"
        onClick={() => onChoose(element.globalId)}
        onPointerEnter={() => check.point(element.globalId)}
        onPointerLeave={() => check.point(null)}
        className={cn(ROW, chosen ? 'bg-selected' : check.pointed === element.globalId && 'bg-hover')}
      >
        {mark}
        <span className="min-w-0 flex-1 truncate font-medium">{nameOf(element)}</span>
        {note && (
          <>
            <CommentPin as="span" color={markInk(note)} className="h-5 min-w-5" />
            <span className="sr-only">{t('marks.pin', { number: note.number })}</span>
          </>
        )}
        {element.storeyName && <span className="shrink-0 text-xs text-muted-foreground">{element.storeyName}</span>}
        {value && <span className={cn('min-w-12 shrink-0 text-right font-medium tabular-nums', failing && 'text-destructive')}>{value}</span>}
      </button>
    </li>
  )
}
