'use client'

import type { JSX } from 'react'
import { BadgeCheck, CircleHelp, MapPin } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLocale, useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { cn } from '@/lib/utils'
import type { SiteAuthority, SiteCandidate, UnverifiedReason } from '@/lib/site-resolution/wire'

export type SiteCheckKind = 'register' | 'map' | 'typed'

interface SiteFacts {
  check: SiteCheckKind
  site?: SiteCandidate | null
  referenceDate?: string | null
}

export interface SiteMarkProps extends SiteFacts {
  descriptionId: string
  place?: string | null
  reason?: UnverifiedReason | null
  testId?: string
  className?: string
}

const ICON = { register: BadgeCheck, map: MapPin, typed: CircleHelp } as const
const TONE = { register: 'text-success', map: 'text-warning', typed: 'text-muted-foreground' } as const

const sentence = (text: string): string => (/[.!?]$/.test(text) ? `${text} ` : `${text}. `)

function deciding(authority: SiteAuthority): string | null {
  if (authority.status !== 'decided') return null
  const body = authority.bodies.find((entry) => entry.role === 'decides') ?? authority.bodies[0]
  return body.name ?? body.authorityId
}

function useSiteLines({ check, site, referenceDate }: SiteFacts) {
  const t = useTranslations(projectsCopy)
  const { locale } = useLocale()
  const headline = t(check === 'register' ? 'form.address.checked' : check === 'map' ? 'form.address.notOfficial' : 'form.address.unchecked')
  const name = site?.authority ? deciding(site.authority) : null
  const authority = site?.authority ? (name ? t('form.address.authority', { name }) : t('form.address.authorityOpen')) : null
  const day = site?.register.referenceDate ?? referenceDate ?? null
  const asOf = day ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : null
  const attribution = check !== 'register' ? null : site ? site.register.attribution : asOf ? t('form.address.registerAsOf', { date: asOf }) : null
  return { t, headline, authority, attribution }
}

export function SiteMark({ descriptionId, place, reason, testId, className, ...facts }: SiteMarkProps): JSX.Element {
  const { t, headline, authority, attribution } = useSiteLines(facts)
  const Icon = ICON[facts.check]
  const why = facts.check === 'typed' && reason ? t(`form.address.reason.${reason}`) : null
  const lines = [
    { text: place, id: 'place' },
    { text: why, id: 'reason' },
    { text: authority, id: 'authority' },
    { text: attribution, id: 'attribution' },
  ].filter((line): line is { text: string; id: string } => Boolean(line.text))
  return (
    <span className={cn('inline-flex', className)} data-testid="site-check" data-check={facts.check}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            tabIndex={0}
            aria-label={headline}
            className={cn('focus-visible:ring-ring/50 inline-flex rounded-full focus-visible:ring-[3px]', TONE[facts.check])}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="flex max-w-72 flex-col gap-0.5 text-left">
          <span className="font-semibold">{headline}</span>
          {lines.map((line) => (
            <span key={line.id} className="font-normal">
              {line.text}
            </span>
          ))}
        </TooltipContent>
      </Tooltip>
      <span id={descriptionId} className="sr-only" data-testid={testId}>
        <span>{sentence(headline)}</span>
        {lines.map((line) => (
          <span key={line.id} data-testid={`site-check-${line.id}`}>
            {sentence(line.text)}
          </span>
        ))}
      </span>
    </span>
  )
}

const HEADLINE_TONE = { register: 'text-success', map: 'text-warning', typed: 'text-foreground' } as const

/** The check in words under the field; the mark in the field carries the same for a screen reader. */
export function SiteLine({ reason, ...facts }: SiteFacts & { reason?: UnverifiedReason | null }): JSX.Element {
  const { t, headline, authority, attribution } = useSiteLines(facts)
  const typed = facts.check === 'typed'
  return (
    <div aria-hidden className="text-muted-foreground text-pretty text-[13px]" data-testid="site-check-line">
      <p>
        <span className={cn('font-medium', HEADLINE_TONE[facts.check])}>{headline}</span>
        {authority && <> · {authority}</>}
      </p>
      {typed && reason && <p>{t(`form.address.reason.${reason}`)}</p>}
      {typed && <p>{t('form.address.stillPossible')}</p>}
      {attribution && <p className="text-xs">{attribution}</p>}
    </div>
  )
}

export function SiteNotes(facts: SiteFacts): JSX.Element | null {
  const { authority, attribution } = useSiteLines(facts)
  if (facts.check !== 'register' || (!authority && !attribution)) return null
  return (
    <span className="text-muted-foreground mt-0.5 flex flex-col text-xs" data-testid="project-step-address-notes">
      {authority && <span>{authority}</span>}
      {attribution && <span data-testid="project-step-address-attribution">{attribution}</span>}
    </span>
  )
}
