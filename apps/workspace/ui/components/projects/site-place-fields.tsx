'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { SITE_SUBDIVISIONS } from '@/lib/project-profile/intake-stages/project-basis'
import type { SiteCandidate } from '@/lib/site-resolution/wire'

export const SITE_COUNTRIES = ['at', 'de', 'ch', 'other'] as const

export interface SitePlace {
  country: string
  federalState: string
}

export const EMPTY_SITE_PLACE: SitePlace = { country: '', federalState: '' }

export function sitePlaceOf(site: Pick<SiteCandidate, 'country' | 'state'>): SitePlace {
  const country = site.country.toLowerCase()
  return {
    country: (SITE_COUNTRIES as readonly string[]).includes(country) ? country : 'other',
    federalState: country === SITE_SUBDIVISIONS.country ? (site.state?.federalState ?? '') : '',
  }
}

const UNSET = 'unset'

interface SitePlaceProps {
  value: SitePlace
  onChange: (next: SitePlace) => void
  disabled: boolean
}

export function SitePlaceSummary(props: SitePlaceProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const [changing, setChanging] = useState(false)
  if (changing) return <SitePlaceFields {...props} autoFocus />
  const { country, federalState } = props.value
  const named = country ? t(`form.site.country.${country}` as Parameters<typeof t>[0]) : t('form.site.countryOpen')
  const state = federalState ? t(`form.site.state.${federalState}` as Parameters<typeof t>[0]) : t('form.site.federalStateOpen')
  return (
    <div className="text-muted-foreground -mt-2 flex items-center gap-1 text-[13px]" data-testid="create-project-site">
      <span data-testid="create-project-site-summary">
        {country === SITE_SUBDIVISIONS.country ? `${named}, ${state}` : named}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setChanging(true)}
        disabled={props.disabled}
        aria-label={t('form.site.changeLabel')}
        className="text-foreground h-8 px-2 text-[13px] font-normal underline underline-offset-4 hover:bg-transparent"
        data-testid="create-project-site-change"
      >
        {t(country ? 'form.site.change' : 'form.site.choose')}
      </Button>
    </div>
  )
}

export function SitePlaceFields({
  value,
  onChange,
  disabled,
  autoFocus,
}: SitePlaceProps & { autoFocus?: boolean }): JSX.Element {
  const t = useTranslations(projectsCopy)
  const subdivided = value.country === SITE_SUBDIVISIONS.country
  return (
    <Field data-testid="create-project-site">
      <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="create-project-country">{t('form.site.countryLabel')}</FieldLabel>
          <Select
            value={value.country || UNSET}
            onValueChange={(next) =>
              onChange({ country: next === UNSET ? '' : next, federalState: next === SITE_SUBDIVISIONS.country ? value.federalState : '' })
            }
            disabled={disabled}
          >
            <SelectTrigger autoFocus={autoFocus} className="phone:w-full" id="create-project-country" data-testid="create-project-country">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNSET}>{t('form.site.unset')}</SelectItem>
              {SITE_COUNTRIES.map((country) => (
                <SelectItem key={country} value={country}>
                  {t(`form.site.country.${country}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="create-project-federal-state">{t('form.site.federalStateLabel')}</FieldLabel>
          <Select
            value={value.federalState || UNSET}
            onValueChange={(next) => onChange({ country: SITE_SUBDIVISIONS.country, federalState: next === UNSET ? '' : next })}
            disabled={disabled || !subdivided}
          >
            <SelectTrigger className="phone:w-full" id="create-project-federal-state" data-testid="create-project-federal-state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNSET}>{t('form.site.fromPostalCode')}</SelectItem>
              {SITE_SUBDIVISIONS.options.map((state) => (
                <SelectItem key={state.token} value={state.token}>
                  {t(`form.site.state.${state.token}` as Parameters<typeof t>[0])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <FieldDescription>{t('form.site.help')}</FieldDescription>
    </Field>
  )
}

export function setSitePlace(formData: FormData, value: SitePlace): void {
  if (value.country) formData.set('country', value.country)
  if (value.country === SITE_SUBDIVISIONS.country && value.federalState) formData.set('federal_state', value.federalState)
}
