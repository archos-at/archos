'use client'

import type { JSX } from 'react'
import { BadgeCheck, MapPin, PenLine } from 'lucide-react'
import { Chip, ChipLabel } from '@/components/ui/chip'
import { useLocale, useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { SiteAuthority, SiteCandidate } from '@/lib/site-resolution/wire'

export type SiteCheckKind = 'register' | 'map' | 'typed'

export interface SiteCheckProps {
  check: SiteCheckKind
  site?: SiteCandidate | null
  referenceDate?: string | null
}

function deciding(authority: SiteAuthority): string | null {
  if (authority.status !== 'decided') return null
  const body = authority.bodies.find((entry) => entry.role === 'decides') ?? authority.bodies[0]
  return body.name ?? body.authorityId
}

export function SiteCheck({ check, site, referenceDate }: SiteCheckProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const { locale } = useLocale()
  if (check === 'map') {
    return (
      <Chip size="sm" variant="warning" data-testid="site-check" data-check="map">
        <MapPin aria-hidden />
        <ChipLabel>{t('form.address.notOfficial')}</ChipLabel>
      </Chip>
    )
  }
  if (check === 'typed') {
    return (
      <Chip size="sm" variant="muted" data-testid="site-check" data-check="typed">
        <PenLine aria-hidden />
        <ChipLabel>{t('form.address.unchecked')}</ChipLabel>
      </Chip>
    )
  }
  const authority = site?.authority ? deciding(site.authority) : null
  const day = site?.register.referenceDate ?? referenceDate ?? null
  const asOf = day ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : null
  return (
    <span className="flex flex-col items-start gap-1" data-testid="site-check" data-check="register">
      <Chip size="sm" variant="success">
        <BadgeCheck aria-hidden />
        <ChipLabel>{t('form.address.checked')}</ChipLabel>
      </Chip>
      {site?.authority && (
        <span className="text-muted-foreground text-xs" data-testid="site-check-authority">
          {authority ? t('form.address.authority', { name: authority }) : t('form.address.authorityOpen')}
        </span>
      )}
      {(site || asOf) && (
        <span className="text-muted-foreground text-xs" data-testid="site-check-attribution">
          {site ? site.register.attribution : t('form.address.registerAsOf', { date: asOf ?? '' })}
        </span>
      )}
    </span>
  )
}
