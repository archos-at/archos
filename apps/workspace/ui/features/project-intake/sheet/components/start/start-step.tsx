'use client'

import { useState, type FormEvent, type JSX, type KeyboardEvent } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { Textarea } from '@/components/ui/textarea'
import { useLocale, useTranslations, type Locale, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { intakeStartCopy } from '@/i18n/namespaces/intake-start'
import type { IntakeView } from '@/lib/project-intake/types'
import { startClass, startDocuments, startPlace, stillReading } from '../../lib/start'
import { valuesFound } from '../../../components/reading/reading-milestones'
import type { SetupStepProps } from '../steps/types'
import { SiteQuestion } from './site-question'

export function startLine(view: IntakeView, t: Translator, locale: Locale): string {
  const { read, total, unreadable, unread } = startDocuments(view)
  const reading = stillReading(view)
  const documents = [
    reading ? t('facts.reading', { read, total }) : t('facts.documents', { count: total }),
    ...(unreadable > 0 ? [t('facts.unreadable', { count: unreadable })] : []),
    ...(!reading && unread > 0 ? [t('facts.unread', { count: unread })] : []),
  ].join(', ')
  const place = startPlace(view, locale)
  const site =
    place.kind === 'known' ? place.name : place.kind === 'contested' ? t('facts.sites', { sites: place.names.join(` ${t('facts.or')} `) }) : null
  const building = startClass(view)
  const names = building && [
    ...(building.values.length > 0 ? [t('facts.class', { value: building.values.join(', ') })] : []),
    ...(building.highRise ? [t('facts.highRise')] : []),
  ].join(', ')
  const classes = building && (building.certainty === 'confirmed' ? names : `${names} (${t(`facts.${building.certainty}`)})`)
  return [documents, site, classes].filter(Boolean).join(' · ')
}

export interface StartStepProps
  extends Pick<SetupStepProps, 'view' | 'projectId' | 'busy' | 'canDecide' | 'onDecide' | 'onRefresh' | 'onGoTo'> {
  onAsk: (question: string) => void
}

export function StartStep({ view, projectId, busy, canDecide, onDecide, onRefresh, onGoTo, onAsk }: StartStepProps): JSX.Element {
  const t = useTranslations(intakeStartCopy)
  const { locale } = useLocale()
  const [siteLater, setSiteLater] = useState(false)
  const reading = stillReading(view)
  const asksSite = canDecide && !reading && !siteLater && startPlace(view, locale).kind === 'unknown'
  return (
    <div className="mx-auto w-full max-w-[640px] md:pt-10" data-testid="setup-start">
      <h1 className={PAGE_TITLE_CLASS}>{t(reading ? 'title.reading' : 'title.read')}</h1>
      <p role="status" className="text-muted-foreground mt-1.5 text-pretty text-sm" data-testid="setup-start-line">
        {startLine(view, t, locale)}
      </p>
      {reading && <p className="text-muted-foreground mt-1 text-pretty text-[13px]">{t('whileReading')}</p>}
      {asksSite && (
        <SiteQuestion projectId={projectId} busy={busy} onDecide={onDecide} onRefresh={onRefresh} onLater={() => setSiteLater(true)} />
      )}
      <FirstQuestion view={view} onAsk={onAsk} />
      <ProfileRow view={view} onOpen={() => onGoTo('profile')} />
    </div>
  )
}

function FirstQuestion({ view, onAsk }: { view: IntakeView; onAsk: (question: string) => void }): JSX.Element {
  const t = useTranslations(intakeStartCopy)
  const tStarter = useTranslations(chatCopy, 'projectStarters')
  const [question, setQuestion] = useState('')
  const starters = view.start?.starters ?? []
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
      <form onSubmit={submit} className="relative mt-6">
        <Textarea
          rows={3}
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
          data-attr="setup-start-ask"
        >
          <ArrowUp aria-hidden />
        </Button>
      </form>
      {starters.length > 0 && (
        <ul aria-label={t('ask.starters')} className="mt-3 flex flex-col gap-1.5" data-testid="setup-start-questions">
          {starters.map(({ kind, documentName }) => {
            const text = tStarter(`questions.${kind}`, { document: documentName })
            return (
              <li key={`${kind}-${documentName}`}>
                <Button
                  type="button"
                  variant="secondary"
                  className="touch-target h-auto w-full justify-start whitespace-normal break-words px-3.5 py-2.5 text-left font-normal"
                  onClick={() => onAsk(text)}
                  data-attr="setup-start-question"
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

function ProfileRow({ view, onOpen }: { view: IntakeView; onOpen: () => void }): JSX.Element {
  const t = useTranslations(intakeStartCopy)
  const found = valuesFound(view)
  const contradictions = view.contradictions.length
  const said = [
    found > 0 ? t('profile.found', { count: found }) : t('profile.none'),
    ...(contradictions > 0 ? [t('profile.contested', { count: contradictions })] : []),
  ].join(', ')
  return (
    <p className="text-muted-foreground border-border mt-8 flex items-center justify-between gap-3 border-t pt-3 text-[13px]" data-testid="setup-start-profile">
      <span className="min-w-0">
        {t('profile.label')}: {said}
      </span>
      <Button type="button" variant="inline" className="touch-target shrink-0 text-[13px]" onClick={onOpen} data-attr="setup-start-profile">
        {t('profile.open')}
      </Button>
    </p>
  )
}
