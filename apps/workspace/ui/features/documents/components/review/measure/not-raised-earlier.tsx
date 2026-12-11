'use client'

import type { JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { NotRaisedView } from '@/lib/annotations/set-aside-wire'

function useShortDate(): (iso: string | null) => string | null {
  const { locale } = useLocale()
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  return (iso) => (iso ? format.format(new Date(iso)) : null)
}

/** The quiet line said after marking when findings set aside earlier were not raised again, with a way to see them and why. */
export function NotRaisedEarlier({ items }: { items: readonly NotRaisedView[] }): JSX.Element | null {
  const t = useTranslations(sheetReviewCopy, 'notRaised')
  const date = useShortDate()
  if (items.length === 0) return null
  return (
    <details className="group/earlier text-meta text-muted-foreground" data-testid="not-raised-earlier">
      <summary
        className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
        data-attr="not-raised-earlier-show"
      >
        <span role="status">{t('earlier', { count: items.length })}</span>
        <span className="text-foreground inline-flex items-center gap-0.5 underline-offset-2 group-hover/earlier:underline">
          <span className="group-open/earlier:hidden">{t('show')}</span>
          <span className="hidden group-open/earlier:inline">{t('hide')}</span>
          <ChevronDown className="size-3.5 transition-transform group-open/earlier:rotate-180 motion-reduce:transition-none" aria-hidden />
        </span>
      </summary>
      <ul className="mt-1.5 flex flex-col gap-2 border-l pl-3">
        {items.map((item) => {
          const when = date(item.setAsideAt)
          const who = item.setAsideByName && when ? t('byOn', { name: item.setAsideByName, date: when }) : (item.setAsideByName ?? when)
          return (
            <li key={item.annotationId} className="flex flex-col" data-testid="not-raised-earlier-item">
              <span className="text-foreground text-sm">{item.body}</span>
              <span>
                {[t('page', { page: item.page }), t(`reasons.${item.reason}`), item.note, who].filter(Boolean).join(' · ')}
              </span>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
