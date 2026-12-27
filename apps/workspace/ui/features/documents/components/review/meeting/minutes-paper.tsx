'use client'

import { useState, type JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { formatShortDay } from '@/lib/format'
import type { MinutesContent, MinutesItem, MinutesPerson, MinutesResponse } from '@/lib/review-meetings/wire'
import { cn } from '@/lib/utils'
import { CHANGE_MARK } from '../../../lib/mark-ref'

const WITH_YEAR = '0000-01-01'

const named = (person: Pick<MinutesPerson, 'name' | 'label'>) => (person.label ? `${person.name} (${person.label})` : person.name)

function Pin({ number, byAgent, x, y }: { number: number; byAgent: boolean; x: number; y: number }): JSX.Element {
  return (
    <span
      className={cn(
        'absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-900 bg-white text-[8px] leading-none font-semibold text-neutral-900 tabular-nums',
        byAgent && 'border-dashed'
      )}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      data-testid="minutes-pin"
    >
      {number}
    </span>
  )
}

export function MinutesPaper({ content, sheetImageUrl }: { content: MinutesContent; sheetImageUrl: string | null }): JSX.Element {
  const t = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const day = (value: string) => formatShortDay(value, locale)
  const external = content.copy === 'external'
  const [sheetLoads, setSheetLoads] = useState(true)
  const subtitle = [content.project, content.sheet, content.revisionNumber !== null ? t('minutes.paper.revision', { number: content.revisionNumber }) : null]
    .filter(Boolean)
    .join(' · ')
  const pins = content.items.filter((item): item is MinutesItem & { pin: NonNullable<MinutesItem['pin']> } => item.pin?.page === 1)
  const decisionOf = (item: MinutesItem) =>
    item.decision === 'recorded' ? (item.decisionText ?? t('minutes.paper.none')) : t(`minutes.paper.decisions.${item.decision}`)
  const responseOf = (response: MinutesResponse) => {
    if (response.follows) return t('minutes.paper.follows')
    if (response.response) {
      const value = t(`minutes.paper.responseValues.${response.response}`)
      return response.respondedOn ? t('minutes.paper.responseOn', { response: value, day: day(response.respondedOn) }) : value
    }
    return response.dueOn ? t('minutes.paper.notGivenDue', { day: day(response.dueOn) }) : t('minutes.paper.notGiven')
  }
  const leftOutParts = content.leftOut
    ? [
        content.leftOut.items > 0 ? t('minutes.paper.leftOutItems', { count: content.leftOut.items }) : null,
        content.leftOut.readings > 0 ? t('minutes.paper.leftOutReadings', { count: content.leftOut.readings }) : null,
      ].filter((part): part is string => part !== null)
    : []
  const changes = content.changes.rows

  return (
    <article
      className="flex min-h-[29.7cm] w-full max-w-[21cm] flex-col gap-4 bg-white px-[1.6cm] py-[1.4cm] text-[11px] leading-snug text-neutral-900 shadow-floating print:min-h-0 print:max-w-none print:break-after-page print:p-0 print:shadow-none"
      data-testid={`minutes-paper-${content.copy}`}
    >
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{external ? t('minutes.paper.titleExternal') : t('minutes.paper.title')}</h2>
          <p className="text-neutral-700">{subtitle}</p>
        </div>
        <div className="shrink-0 text-right text-neutral-700">
          {content.office && <p>{content.office}</p>}
          <p>{t('minutes.paper.asOf', { date: formatShortDay(content.day, locale, WITH_YEAR) })}</p>
        </div>
      </header>

      <p data-testid="minutes-meeting">
        {content.meeting ? (
          <>
            <strong className="font-semibold">{t('minutes.paper.meeting', { day: day(content.meeting.day) })}</strong>
            {content.meeting.present.length > 0 &&
              ` · ${t('minutes.paper.here', { names: content.meeting.present.map((person) => person.name).join(', ') })}`}
            {content.meeting.absent.length > 0 && ` · ${t('minutes.paper.absent', { names: content.meeting.absent.map(named).join(', ') })}`}
          </>
        ) : (
          t('minutes.paper.noMeeting')
        )}
      </p>

      {content.contents.sheet && sheetImageUrl && sheetLoads && (
        <figure className="relative border border-neutral-300" aria-label={t('minutes.paper.sheetLabel')}>
          {/* oxlint-disable-next-line nextjs/no-img-element -- a signed thumbnail URL the optimizer cannot fetch */}
          <img src={sheetImageUrl} alt="" className="block h-auto w-full grayscale" onError={() => setSheetLoads(false)} />
          {pins.map((item) => (
            <Pin key={item.annotationId} number={item.number} byAgent={item.byAgent} x={item.pin.x} y={item.pin.y} />
          ))}
        </figure>
      )}

      {content.items.length > 0 ? (
        <table className="w-full border-collapse" data-testid="minutes-items">
          <thead>
            <tr className="border-b border-neutral-900 text-left align-bottom">
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.no')}</th>
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.type')}</th>
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.itemTitle')}</th>
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.decision')}</th>
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.actionBy')}</th>
              <th className="py-1 pr-2 font-semibold">{t('minutes.paper.due')}</th>
              <th className="py-1 font-semibold">{t('minutes.paper.status')}</th>
            </tr>
          </thead>
          <tbody>
            {content.items.map((item) => (
              <tr key={item.annotationId} className="border-b border-neutral-300 align-top break-inside-avoid" data-testid="minutes-item">
                <td className="py-1 pr-2 tabular-nums">{item.number}</td>
                <td className="py-1 pr-2">{t(`minutes.paper.kinds.${item.kind}`)}</td>
                <td className="py-1 pr-2">{item.title}</td>
                <td className="max-w-[16ch] py-1 pr-2">{decisionOf(item)}</td>
                <td className="py-1 pr-2 whitespace-nowrap">{item.actionBy ?? t('minutes.paper.none')}</td>
                <td className="py-1 pr-2 whitespace-nowrap">{item.dueOn ? day(item.dueOn) : t('minutes.paper.none')}</td>
                <td className="py-1 whitespace-nowrap">{t(`minutes.paper.statuses.${item.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{t('minutes.paper.empty')}</p>
      )}

      {leftOutParts.length > 0 && content.leftOut && (
        <p className="text-neutral-600" data-testid="minutes-left-out">
          {t('minutes.paper.leftOut', {
            count: content.leftOut.items + content.leftOut.readings,
            parts: leftOutParts.length === 2 ? t('minutes.paper.and', { first: leftOutParts[0], second: leftOutParts[1] }) : leftOutParts[0],
          })}
        </p>
      )}

      {content.contents.changes && changes.length > 0 && (
        <section className="flex flex-col gap-1" data-testid="minutes-changes">
          <h3 className="font-semibold">
            {content.changes.sinceRevision !== null
              ? t('minutes.paper.changesTitle', { count: changes.length, number: content.changes.sinceRevision })
              : t('minutes.paper.changesTitlePlain', { count: changes.length })}
          </h3>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-neutral-900 text-left">
                <th className="w-[5ch] py-1 pr-2 font-semibold">{t('minutes.paper.no')}</th>
                <th className="py-1 pr-2 font-semibold">{t('minutes.paper.change')}</th>
                <th className="py-1 font-semibold">{t('minutes.paper.status')}</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => (
                <tr key={change.annotationId} className="border-b border-neutral-300 align-top break-inside-avoid">
                  <td className="py-1 pr-2 tabular-nums">{change.answers ?? CHANGE_MARK}</td>
                  <td className="py-1 pr-2">{change.title}</td>
                  <td className="py-1">
                    {change.answers !== null
                      ? t('minutes.paper.answers', { number: change.answers })
                      : change.notedBy.length > 0
                        ? t('minutes.paper.noted', { names: change.notedBy.join(', ') })
                        : t('minutes.paper.notNoted')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {content.readings.map((reading) => (
        <p key={reading.text} data-testid="minutes-reading">
          {reading.text}
        </p>
      ))}

      <div className="flex flex-col gap-0.5">
        {content.distribution.length > 0 && (
          <p data-testid="minutes-distribution">
            <strong className="font-semibold">{t('minutes.paper.distribution')}</strong>
            {` · ${content.distribution.map(named).join(', ')}`}
          </p>
        )}
        {content.responses.length > 0 && (
          <p data-testid="minutes-responses">
            <strong className="font-semibold">{t('minutes.paper.responses')}</strong>
            {` · ${content.responses.map((response) => `${response.label ?? response.name}: ${responseOf(response)}`).join(' · ')}`}
          </p>
        )}
      </div>

      <footer className="mt-auto pt-4 text-neutral-600">{t('minutes.paper.createdWith')}</footer>
    </article>
  )
}
