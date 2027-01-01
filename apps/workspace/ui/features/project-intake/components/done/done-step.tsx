'use client'

import { useState, type CSSProperties, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowRight, ArrowUp, Check } from 'lucide-react'
import { RisingWords } from '@/components/motion/rising-words'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { Textarea } from '@/components/ui/textarea'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { intakeDoneCopy } from '@/i18n/namespaces/intake-done'
import type { IntakeStart, IntakeView } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { baseKeyOf, displayValue } from '../../lib/display'
import { questionRound } from '../../lib/question-round'
import { leadDerivation } from '../profile/profile-review'
import { SectionDrawing } from './section-drawing'

type Starters = IntakeStart['starters']

export interface DoneStepProps {
  view: IntakeView
  projectName?: string
  starters: Starters
  onAsk: (question: string) => void
}

export function DoneStep({ view, projectName, starters, onAsk }: DoneStepProps): JSX.Element {
  const t = useTranslations(intakeDoneCopy)
  return (
    <div data-testid="setup-done">
      <h1 className={cn(PAGE_TITLE_CLASS, 'flex items-center gap-3.5')}>
        <span aria-hidden className="bg-success-subtle text-success flex size-8 shrink-0 items-center justify-center rounded-full">
          <Check className="size-[18px]" strokeWidth={2.5} />
        </span>
        <span>
          <RisingWords text={t('title')} />
        </span>
      </h1>
      <p role="status" className="arrives-after-words text-muted-foreground mt-1.5 text-pretty text-sm">
        {t('lead')}
      </p>
      <FirstQuestion starters={starters} onAsk={onAsk} />
      <TitleBlock view={view} projectName={projectName} />
    </div>
  )
}

export function DoneFooter({ view, onAnswer, onLeave }: { view: IntakeView; onAnswer: () => void; onLeave: () => void }): JSX.Element {
  const t = useTranslations(intakeDoneCopy)
  const open = view.canDecide ? questionRound(view).openIds.length : 0
  return (
    <footer
      className="border-border flex shrink-0 flex-col gap-3 border-t px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:h-[72px] md:flex-row md:items-center md:justify-between md:gap-6 md:px-9 md:py-0"
      data-testid="setup-done-footer"
    >
      {open > 0 ? (
        <p className="text-muted-foreground min-w-0 text-[13px]">
          <span aria-hidden className="text-warning mr-2.5 bg-current inline-block size-[7px] rounded-full align-middle" />
          {t('open', { count: open })}{' '}
          <Button type="button" variant="inline" className="touch-target text-[13px]" onClick={onAnswer} data-attr="setup-done-answer">
            {t('answer')}
          </Button>
        </p>
      ) : (
        <span />
      )}
      <Button
        type="button"
        className="h-[50px] shrink-0 rounded-xl text-base md:h-[42px] md:rounded-[7px] md:px-5 md:text-sm"
        onClick={onLeave}
        data-attr="setup-done-leave"
      >
        {t('toProject')}
        <ArrowRight aria-hidden />
      </Button>
    </footer>
  )
}

function FirstQuestion({ starters, onAsk }: { starters: Starters; onAsk: (question: string) => void }): JSX.Element {
  const t = useTranslations(intakeDoneCopy)
  const tStarter = useTranslations(chatCopy, 'projectStarters')
  const [question, setQuestion] = useState('')
  const submit = (event?: FormEvent): void => {
    event?.preventDefault()
    const asked = question.trim()
    if (asked) onAsk(asked)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }
  return (
    <>
      <form onSubmit={submit} className="relative mt-5">
        <Textarea
          rows={2}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t('ask.label')}
          placeholder={t('ask.placeholder')}
          className="bg-card resize-none rounded-surface pr-14 text-base"
        />
        <Button
          type="submit"
          size="icon"
          disabled={question.trim() === ''}
          aria-label={t('ask.send')}
          className="absolute bottom-2 right-2 rounded-full pointer-coarse:size-11"
          data-attr="setup-done-ask"
        >
          <ArrowUp aria-hidden />
        </Button>
      </form>
      {starters.length > 0 && (
        <ul aria-label={t('ask.starters')} className="mt-3 flex flex-col gap-1.5" data-testid="setup-done-questions">
          {starters.map(({ kind, documentName }, index) => {
            const text = tStarter(`questions.${kind}`, { document: documentName })
            return (
              <li key={`${kind}-${documentName}`} className="arrives-in-turn" style={{ '--turn': index } as CSSProperties}>
                <Button
                  type="button"
                  variant="secondary"
                  className="touch-target h-auto w-full justify-start whitespace-normal break-words px-3.5 py-2.5 text-left font-normal"
                  onClick={() => onAsk(text)}
                  data-attr="setup-done-question"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function TitleBlock({ view, projectName }: { view: IntakeView; projectName?: string }): JSX.Element {
  const t = useTranslations(intakeDoneCopy)
  const { locale } = useLocale()
  const derivation = leadDerivation(view.derivations)
  const input = (key: string) => derivation?.inputs.find((candidate) => baseKeyOf(candidate.key) === key)
  const shown = (key: string): string | null => {
    const found = input(key)
    return found ? displayValue(found.key, found.value, locale) : null
  }
  const storeys = input('storeys_above_ground')?.value
  const { address, municipality, federalState } = view.readingProgress.site
  const { documentsRead, unreadDocuments, filedUnread = 0 } = view.counts
  const files = documentsRead + unreadDocuments + filedUnread
  const law = (view.applicableLaw?.uses ?? [])
    .filter((use) => use.role === 'binding')
    .slice(0, 2)
    .map((use) => use.designation ?? use.title)
  const buildingClass = derivation?.highRise ? t('sheet.highRise') : derivation?.value ? `GK ${derivation.value}` : null
  const drawn = typeof storeys === 'number' && storeys >= 1 && Number.isInteger(storeys)
  const cells: Array<{ id: string; label: string; value: string | null; wide?: boolean }> = [
    { id: 'project', label: t('sheet.project'), value: projectName ?? null, wide: true },
    { id: 'address', label: t('sheet.address'), value: address ?? municipality ?? federalState, wide: true },
    { id: 'class', label: t('sheet.buildingClass'), value: buildingClass },
    { id: 'escape', label: t('sheet.escapeLevel'), value: shown('escape_level_m') },
    { id: 'storeys', label: t('sheet.storeys'), value: shown('storeys_above_ground') },
    { id: 'units', label: t('sheet.units'), value: shown('use_units') },
    { id: 'documents', label: t('sheet.documents'), value: files > 0 ? t('sheet.files', { count: files }) : null, wide: true },
    { id: 'law', label: t('sheet.law'), value: law.join(' · ') || null, wide: true },
  ]
  return (
    <section
      aria-label={t('sheet.label')}
      className={cn('border-border bg-card mt-6 grid rounded-[4px] border p-3', drawn && 'md:grid-cols-2')}
      data-testid="setup-done-sheet"
    >
      {drawn && (
        <div className="border-foreground/60 flex min-h-[280px] flex-col border p-4 max-md:border-b-0 md:border-r-0">
          <p className="text-muted-foreground text-xs font-medium">{t('sheet.section')}</p>
          <SectionDrawing
            storeys={storeys}
            escapeLevel={shown('escape_level_m')}
            escapeLabel={t('sheet.escapeLevel')}
            groundLabel={t('sheet.ground')}
            label={t('sheet.sectionAlt', { count: storeys })}
          />
        </div>
      )}
      <dl className="border-foreground/60 bg-foreground/60 grid grid-cols-2 content-stretch gap-px border">
        {cells.flatMap(({ id, label, value, wide }, index) =>
          value === null
            ? []
            : [
                <Cell key={id} label={label} wide={wide} large={id === 'project'} turn={index}>
                  {value}
                </Cell>,
              ]
        )}
      </dl>
    </section>
  )
}

function Cell({ label, turn, wide = false, large = false, children }: { label: string; turn: number; wide?: boolean; large?: boolean; children: ReactNode }): JSX.Element {
  return (
    <div className={cn('bg-card min-w-0 px-3.5 py-2.5', wide && 'col-span-2')}>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd style={{ '--turn': turn } as CSSProperties} className={cn('arrives-in-turn mt-0.5 [overflow-wrap:anywhere]', large ? 'text-xl' : 'text-sm font-medium')}>{children}</dd>
    </div>
  )
}
