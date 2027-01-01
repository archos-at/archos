'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLocale, useTranslations } from '@/i18n'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { formatShortDay } from '@/lib/format'
import { minutesBcfHref, saveMinutes } from '@/lib/review-meetings/client'
import { composeMinutes } from '@/lib/review-meetings/minutes'
import type { MinutesContent, MinutesContents, MinutesCopy, MinutesDraftResponse, MinutesRead } from '@/lib/review-meetings/wire'
import { cn } from '@/lib/utils'
import { minutesPageHref } from '../../../lib/minutes-href'
import { MinutesPaper } from './minutes-paper'

type Output = 'pdf' | 'bcf'
type State = 'idle' | 'saving' | 'failed'

const PRINT_PAGE = '@page { size: A4; margin: 14mm }'

interface Common {
  documentId: string
  sheet: string
  revisionNumber: number | null
  backHref: string | null
  sheetImageUrl: string | null
  canWrite: boolean
  print: boolean
}

export type MinutesPageProps = Common & ({ draft: MinutesDraftResponse; saved?: undefined } | { saved: MinutesRead; draft?: undefined })

const countsOf = (content: MinutesContent) => {
  const closed = (status: string) => status === 'closed' || status === 'dismissed'
  return {
    open: content.items.filter((item) => !closed(item.status) && item.kind !== 'suggestion').length,
    suggestions: content.items.filter((item) => !closed(item.status) && item.kind === 'suggestion').length,
    closed: content.items.filter((item) => closed(item.status)).length,
    changes: content.changes.rows.length,
  }
}

const leftOutCount = (content: MinutesContent, contents: MinutesContents) => {
  const left = composeMinutes(content, 'external', contents).leftOut
  return left ? left.items + left.readings : 0
}

function SideGroup({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-muted-foreground text-sm">{label}</h3>
      <div className="bg-card flex flex-col rounded-surface border px-3">{children}</div>
    </section>
  )
}

function SideRow({ children }: { children: ReactNode }): JSX.Element {
  return <label className="flex min-h-11 items-center gap-3 border-b py-2 text-sm last:border-b-0">{children}</label>
}

export function MinutesPage(props: MinutesPageProps): JSX.Element {
  const { documentId, sheet, revisionNumber, backHref, sheetImageUrl, canWrite, print } = props
  const t = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const router = useRouter()
  const office = props.draft ? props.draft.content : props.saved.content
  const [contents, setContents] = useState<MinutesContents>(office.contents)
  const [copy, setCopy] = useState<MinutesCopy>('office')
  const [output, setOutput] = useState<Output>('pdf')
  const [distribution, setDistribution] = useState<ReadonlySet<string>>(
    () => new Set((props.draft?.candidates ?? []).filter((person) => person.ticked).map((person) => person.personId))
  )
  const [state, setState] = useState<State>('idle')

  const candidates = useMemo(() => props.draft?.candidates ?? [], [props.draft])
  const withDistribution = useMemo<MinutesContent>(
    () => (props.draft ? { ...office, distribution: candidates.filter((person) => distribution.has(person.personId)) } : office),
    [props.draft, office, candidates, distribution]
  )
  const reachesColleague = candidates.some((person) => !person.external && distribution.has(person.personId))
  const counts = countsOf(office)
  const hidden = leftOutCount(office, contents)
  const day = (value: string) => formatShortDay(value, locale)

  const save = async (send: boolean) => {
    setState('saving')
    try {
      const saved = await saveMinutes(documentId, { contents, distribution: [...distribution], send })
      if (send && !saved.minutes.sentAt) toast.error(t('minutes.side.notSent'))
      if (output === 'bcf') window.location.assign(minutesBcfHref(documentId, saved.minutes.id))
      router.replace(minutesPageHref(documentId, { minutesId: saved.minutes.id, back: backHref }))
    } catch {
      setState('failed')
    }
  }

  const status = print
    ? t('minutes.printPreview')
    : props.saved
      ? t('minutes.saved', { day: day(props.saved.minutes.day) })
      : t('minutes.preview')
  const toggleContents = (key: keyof MinutesContents) => (checked: boolean | 'indeterminate') =>
    setContents((was) => ({ ...was, [key]: checked === true }))

  return (
    <div className="bg-muted flex min-h-dvh flex-col print:bg-white">
      <style>{PRINT_PAGE}</style>
      <header data-title-bar="" className="bg-background flex min-h-16 items-center gap-4 border-b px-4 print:hidden">
        {backHref && (
          <Link
            href={backHref}
            className="hover:bg-hover inline-flex h-9 items-center gap-2 rounded-control px-2 text-sm pointer-coarse:h-11"
            data-attr="minutes-back"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t('minutes.back')}
          </Link>
        )}
        <h1 className={cn('truncate', PAGE_TITLE_CLASS)}>{sheet}</h1>
        {revisionNumber !== null && <span className="shrink-0 text-sm">{t('minutes.revision', { number: revisionNumber })}</span>}
        <span className="text-muted-foreground truncate text-sm max-md:hidden" data-testid="minutes-status">
          {status}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {props.saved && !print && (
            <Button asChild variant="ghost" data-attr="minutes-bcf-download">
              <a href={minutesBcfHref(documentId, props.saved.minutes.id)} download>
                <Download className="size-4" aria-hidden />
                {t('minutes.side.bcf')}
              </a>
            </Button>
          )}
          {print ? (
            <Button type="button" variant="secondary" onClick={() => window.print()} data-attr="minutes-print" data-testid="minutes-print">
              <Printer className="size-4" aria-hidden />
              {t('minutes.print')}
            </Button>
          ) : (
            <Button asChild variant="ghost" data-attr="minutes-print-view">
              <Link href={minutesPageHref(documentId, { minutesId: props.saved?.minutes.id, print: true, back: backHref })}>
                <Printer className="size-4" aria-hidden />
                {t('minutes.printView')}
              </Link>
            </Button>
          )}
        </span>
      </header>

      {print ? (
        <main className="flex flex-wrap items-start justify-center gap-8 p-8 print:block print:p-0" data-testid="minutes-print-view">
          <MinutesPaper content={composeMinutes(withDistribution, 'office', contents)} sheetImageUrl={sheetImageUrl} />
          <MinutesPaper content={composeMinutes(withDistribution, 'external', contents)} sheetImageUrl={sheetImageUrl} />
        </main>
      ) : (
        <main className="flex flex-1 items-start gap-10 p-8 max-lg:flex-col max-md:p-4 print:block print:p-0">
          <div className="flex min-w-0 flex-1 justify-center">
            <MinutesPaper content={composeMinutes(withDistribution, copy, contents)} sheetImageUrl={sheetImageUrl} />
          </div>
          <aside className="flex w-full shrink-0 flex-col gap-6 lg:w-96 print:hidden" data-testid="minutes-side">
            <div className="flex items-baseline justify-between">
              <h2 className="text-muted-foreground">{props.draft ? t('minutes.side.title') : t('minutes.saved', { day: day(props.saved.minutes.day) })}</h2>
              <span className="text-muted-foreground text-sm">{t('minutes.side.asOf', { day: day(office.day) })}</span>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <span className="text-muted-foreground text-sm">{t('minutes.side.previewAs')}</span>
                <ToggleGroup
                  type="single"
                  segmented
                  value={copy}
                  onValueChange={(value) => value && setCopy(value as MinutesCopy)}
                  aria-label={t('minutes.side.previewAs')}
                  data-testid="minutes-copy"
                >
                  <ToggleGroupItem value="office" data-attr="minutes-copy-office">
                    {t('minutes.side.office')}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="external" data-attr="minutes-copy-external" data-testid="minutes-copy-external">
                    {t('minutes.side.external')}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              {hidden > 0 && <p className="text-muted-foreground text-xs">{t('minutes.side.externalHint', { count: hidden })}</p>}
            </div>

            {props.draft && (
              <>
                <SideGroup label={t('minutes.side.contents')}>
                  {(
                    [
                      ['open', t('minutes.side.open'), counts.open],
                      ['suggestions', t('minutes.side.suggestions'), counts.suggestions],
                      ['closed', t('minutes.side.closed'), counts.closed],
                      [
                        'changes',
                        office.changes.sinceRevision !== null
                          ? t('minutes.side.changes', { number: office.changes.sinceRevision })
                          : t('minutes.side.changesPlain'),
                        counts.changes,
                      ],
                      ['sheet', t('minutes.side.sheet'), null],
                    ] as const
                  ).map(([key, label, count]) => (
                    <SideRow key={key}>
                      <Checkbox checked={contents[key]} onCheckedChange={toggleContents(key)} data-attr="minutes-contents-toggle" />
                      <span className="flex-1">{label}</span>
                      {count !== null && <span className="text-muted-foreground tabular-nums">{count}</span>}
                    </SideRow>
                  ))}
                </SideGroup>

                <SideGroup label={t('minutes.side.output')}>
                  <RadioGroup value={output} onValueChange={(value) => setOutput(value as Output)} className="gap-0">
                    {(
                      [
                        ['pdf', t('minutes.side.pdf'), t('minutes.side.pdfHint')],
                        ['bcf', t('minutes.side.bcf'), t('minutes.side.bcfHint')],
                      ] as const
                    ).map(([value, label, hint]) => (
                      <SideRow key={value}>
                        <RadioGroupItem value={value} data-attr="minutes-output-pick" />
                        <span className="flex flex-col">
                          <span>{label}</span>
                          <span className="text-muted-foreground text-xs">{hint}</span>
                        </span>
                      </SideRow>
                    ))}
                  </RadioGroup>
                </SideGroup>

                <SideGroup label={t('minutes.side.distribution')}>
                  {candidates.length === 0 && <p className="text-muted-foreground py-3 text-sm">{t('minutes.side.nobody')}</p>}
                  {candidates.map((person) => (
                    <SideRow key={person.personId}>
                      <Checkbox
                        checked={distribution.has(person.personId)}
                        onCheckedChange={(checked) =>
                          setDistribution((was) => {
                            const next = new Set(was)
                            if (checked === true) next.add(person.personId)
                            else next.delete(person.personId)
                            return next
                          })
                        }
                        data-attr="minutes-distribution-person"
                      />
                      <span className="flex-1 truncate">{person.name}</span>
                      {person.label && <span className="text-muted-foreground">{person.label}</span>}
                    </SideRow>
                  ))}
                </SideGroup>

                {candidates.length > 0 && (
                  <p className="text-muted-foreground text-xs" data-testid="minutes-send-hint">
                    {t('minutes.side.sendHint')} {candidates.some((person) => person.external) && t('minutes.side.sendHintOutside')}
                  </p>
                )}

                <Arrival>
                  {state === 'failed' && (
                    <p role="alert" className="text-destructive text-sm">
                      {t('minutes.side.failed')}
                    </p>
                  )}
                </Arrival>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={!canWrite || state === 'saving' || !reachesColleague}
                    onClick={() => void save(true)}
                    data-attr="minutes-send"
                    data-testid="minutes-send"
                  >
                    {t('minutes.side.send')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!canWrite || state === 'saving'}
                    onClick={() => void save(false)}
                    data-attr="minutes-save"
                    data-testid="minutes-save"
                  >
                    {state === 'saving' ? t('minutes.side.saving') : t('minutes.side.save')}
                  </Button>
                </div>
              </>
            )}

            {props.saved && (
              <p className="text-muted-foreground text-sm" data-testid="minutes-saved-note">
                {props.saved.minutes.sentDay
                  ? t('minutes.side.sentNote', { day: day(props.saved.minutes.sentDay) })
                  : t('minutes.side.savedNote', { day: day(props.saved.minutes.day) })}
              </p>
            )}
          </aside>
        </main>
      )}
    </div>
  )
}
