'use client'

import { type JSX, type KeyboardEvent, type MouseEvent, useEffect, useLayoutEffect, useRef } from 'react'
import { Check, ChevronLeft, ChevronRight, FileUp, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { animate } from 'motion/react'
import { motionInstant, motionQuick, useMotionToken } from '@/components/motion'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { StoredQuestion, StoredQuestionOption } from '@/lib/conversations/message-prompt'
import type { OpenQuestions } from '../hooks/use-question-drafts'
import { answersFromReply } from '../lib/question-reply'

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
const ANSWERS = '[data-answer]'

interface QuestionPanelProps {
  questions: OpenQuestions
  onPick: (option: string) => void
  onGoTo: (index: number) => void
  waitingRun?: boolean
  onSkipRest?: () => void
  onFiles?: (files: File[]) => void
  acceptedFiles?: string
  office?: OfficeOnCover
}

interface OfficeOnCover {
  name: string | null
  familyOf: (face: string) => string
}

const NO_OFFICE: OfficeOnCover = { name: null, familyOf: (face) => `"${face}", sans-serif` }

/** The second press of a double click lands on the next question, which it does not answer. */
const oncePerClick =
  (choose: () => void) =>
  (event: MouseEvent): void => {
    if (event.detail < 2) choose()
  }

const typesElsewhere = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]') !== null

/** The agent's open question on top of the composer, whose field takes the answer in the person's own words. */
export function QuestionPanel({ questions, onPick, onGoTo, waitingRun = false, onSkipRest, onFiles, acceptedFiles, office = NO_OFFICE }: QuestionPanelProps): JSX.Element {
  const t = useTranslations(chatCopy)
  const { asked, at, total, draft, files } = questions
  const looks = asked.options.length > 0 && asked.options.every((option) => (option.colors?.length ?? 0) >= 3)
  const panel = useRef<HTMLElement>(null)
  const place = `${questions.id}:${at}`
  const shownPlace = useRef(place)
  const appear = useMotionToken(motionQuick)
  useHeightGlide(panel, place)
  const answers = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    if (shownPlace.current === place) return
    shownPlace.current = place
    if (answers.current && appear !== motionInstant) animate(answers.current, { opacity: [0, 1] }, appear)
  }, [place, appear])

  useEffect(() => {
    if (document.activeElement === document.body && window.matchMedia?.('(pointer: fine)').matches) {
      answers.current?.querySelector<HTMLElement>(ANSWERS)?.focus({ preventScroll: true })
    }
  }, [questions.id, at])

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      if (!/^[1-9]$/.test(event.key) || typesElsewhere(event.target)) return
      const answer = answers.current?.querySelectorAll<HTMLElement>(ANSWERS)[Number(event.key) - 1]
      if (!answer) return
      event.preventDefault()
      answer.click()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const walk = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = STEPS[event.key]
    if (step === undefined) return
    const rows = Array.from(answers.current?.querySelectorAll<HTMLElement>(ANSWERS) ?? [])
    const row = rows[rows.indexOf(document.activeElement as HTMLElement) + step]
    if (!row) return
    event.preventDefault()
    row.focus()
  }

  return (
    <section
      ref={panel}
      aria-label={t('agentPrompt.needsInput')}
      data-testid="agent-questions"
      className="border-border -mx-3 -mt-2.5 mb-2 border-b px-2 pt-2 pb-2 @min-[40rem]/chat:-mx-4"
    >
      <header className="flex items-start gap-2 pr-1 pl-2.5 @min-[40rem]/chat:pr-2 @min-[40rem]/chat:pl-3.5">
        <div className="min-w-0 flex-1 py-1.5" aria-live="polite">
          {waitingRun ? (
            <p className="text-muted-foreground text-xs">{t('agentPrompt.questions.runWaits')}</p>
          ) : asked.header ? (
            <p className="text-muted-foreground truncate text-xs">
              <span className="block truncate">{asked.header}</span>
            </p>
          ) : null}
          <h3 className="text-sm font-medium text-pretty">
            {asked.question}
          </h3>
        </div>
        <div className="text-muted-foreground flex shrink-0 items-center">
          {total > 1 ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                data-attr="chat-question-back"
                aria-label={t('agentPrompt.questions.back')}
                disabled={at === 0}
                onClick={() => onGoTo(at - 1)}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <span className="text-xs tabular-nums">
                {t('agentPrompt.questions.progress', { current: at + 1, total })}
              </span>
              <Button
                variant="ghost"
                size="icon"
                data-attr="chat-question-forward"
                aria-label={t('agentPrompt.questions.next')}
                disabled={at + 1 === total}
                onClick={() => onGoTo(at + 1)}
              >
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </>
          ) : null}
          {onSkipRest ? (
            <Button
              variant="ghost"
              size="icon"
              data-attr="chat-question-dismiss"
              aria-label={t('agentPrompt.questions.skipRest')}
              title={t('agentPrompt.questions.skipRest')}
              onClick={onSkipRest}
            >
              <X className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
      </header>
      {asked.options.length > 0 || asked.takesFile ? (
        <div
          ref={answers}
          role="group"
          aria-label={asked.question}
          onKeyDown={walk}
          className={cn(
            'max-h-(--answers-height,45dvh) overflow-y-auto overscroll-contain',
            looks && 'sm:grid sm:grid-cols-3 sm:gap-3 sm:px-2.5 sm:py-2 @min-[40rem]/chat:sm:px-3.5'
          )}
        >
          {asked.options.map((option, index) => {
            const Answer = looks ? LookAnswer : AnswerRow
            return (
              <Answer
                key={option.label}
                place={index + 1}
                several={asked.multiSelect}
                picked={draft.picked.includes(option.label)}
                option={option}
                office={office}
                onChoose={() => onPick(option.label)}
              />
            )
          })}
          {asked.takesFile ? (
            <>
              <AnswerRow
                place={asked.options.length + 1}
                picked={files.length > 0}
                option={{
                  label: t('agentPrompt.questions.upload'),
                  ...(files.length > 0 ? { description: files.join(', ') } : {}),
                }}
                icon={<FileUp className="size-3.5" aria-hidden />}
                onChoose={() => fileInput.current?.click()}
              />
              <input
                ref={fileInput}
                type="file"
                hidden
                aria-label={t('agentPrompt.questions.upload')}
                accept={acceptedFiles}
                multiple
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  if (picked.length > 0) onFiles?.(picked)
                }}
              />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

interface AnswerProps {
  place: number
  several?: boolean
  picked: boolean
  option: StoredQuestionOption
  icon?: JSX.Element
  office?: OfficeOnCover
  onChoose: () => void
}

function AnswerRow({
  place,
  several = false,
  picked,
  option,
  icon,
  onChoose,
}: AnswerProps): JSX.Element {
  return (
    <button
      type="button"
      data-answer
      data-attr="chat-question-choose"
      aria-pressed={picked}
      aria-keyshortcuts={place < 10 ? String(place) : undefined}
      onClick={oncePerClick(onChoose)}
      className={cn(
        'hover:bg-hover focus-visible:bg-hover focus-visible:ring-ring/50 flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none! @min-[40rem]/chat:px-3.5 focus-visible:ring-2 focus-visible:ring-inset',
        picked && 'bg-hover'
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-6 shrink-0 items-center justify-center border text-xs tabular-nums',
          several ? 'rounded-inline' : 'rounded-md',
          picked ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground border-border'
        )}
      >
        {picked ? <Check className="size-3.5" /> : (icon ?? (several ? null : place))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
          {option.label}
          {option.recommended ? <Recommended /> : null}
        </span>
        {option.description ? (
          <span className="text-muted-foreground block text-xs text-pretty">{option.description}</span>
        ) : null}
      </span>
      {option.colors ? (
        <span className="flex shrink-0 -space-x-1" aria-hidden>
          {option.colors.map((color, index) => (
            <span
              key={index}
              className="ring-card size-5 rounded-full border border-black/10 ring-2"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
      ) : null}
    </button>
  )
}

function Recommended(): JSX.Element {
  const t = useTranslations(chatCopy)
  return <span className="text-muted-foreground text-xs">{t('agentPrompt.questions.recommended')}</span>
}

function LookAnswer({ place, picked, option, office = NO_OFFICE, onChoose }: AnswerProps): JSX.Element {
  const [paper, ink, accent] = option.colors ?? []
  return (
    <button
      type="button"
      data-answer
      data-attr="chat-question-choose"
      aria-pressed={picked}
      aria-keyshortcuts={place < 10 ? String(place) : undefined}
      onClick={oncePerClick(onChoose)}
      className="group/look flex w-full items-center gap-3 px-2.5 py-1 text-left outline-none! max-sm:min-h-15 sm:flex-col sm:items-stretch sm:gap-2 sm:p-0"
    >
      <span
        aria-hidden
        className={cn(
          'rounded-inline relative flex h-[52px] w-[72px] shrink-0 flex-col justify-end gap-1 overflow-hidden p-1.5 shadow-sm ring-inset group-focus-visible/look:ring-ring/50 group-focus-visible/look:ring-2 sm:h-[132px] sm:w-full sm:gap-2 sm:p-4',
          picked && 'ring-foreground! ring-2'
        )}
        style={{ backgroundColor: paper, color: ink }}
      >
        <span
          className="line-clamp-2 text-[11px] leading-tight sm:text-xl"
          style={{ fontFamily: option.face ? office.familyOf(option.face) : undefined }}
        >
          {office.name ?? option.label}
        </span>
        <span className="block h-0.5 w-4 shrink-0 sm:h-1 sm:w-8" style={{ backgroundColor: accent }} />
        {picked ? <Check className="absolute top-1.5 right-1.5 size-4 sm:top-3 sm:right-3" /> : null}
      </span>
      <span className="min-w-0 text-sm">
        {option.label}
        {option.recommended ? <span className="block"><Recommended /></span> : null}
        {option.description ? <span className="sr-only">, {option.description}</span> : null}
      </span>
    </button>
  )
}

/** What the thread keeps of the questions: the answers once given, or whom they wait for. */
export function AskedQuestions({
  questions,
  answers,
  isAddressee,
  addresseeName,
}: {
  questions: readonly StoredQuestion[]
  answers?: string
  isAddressee: boolean
  addresseeName?: string | null
}): JSX.Element {
  const t = useTranslations(chatCopy)
  const shown = answers !== undefined || !isAddressee
  const rows =
    answers === undefined ? questions.map(({ question }) => ({ question, answer: '' })) : answersFromReply(answers)
  return (
    <Arrival>
      {shown && (
        <div className="flex w-full max-w-xl flex-col gap-2" data-testid="asked-questions">
          <dl className="border-border flex flex-col gap-2 border-l-2 pl-3">
            {rows.map(({ question, answer }, index) => (
              <div key={index}>
                <dt className="text-muted-foreground text-xs">{question}</dt>
                {answer ? <dd className="text-sm break-words whitespace-pre-line">{answer}</dd> : null}
              </div>
            ))}
          </dl>
          {answers === undefined ? (
            <p className="text-muted-foreground text-xs">
              {addresseeName ? t('agentPrompt.awaitingOther', { name: addresseeName }) : t('agentPrompt.awaitingSomeone')}
            </p>
          ) : null}
        </div>
      )}
    </Arrival>
  )
}
