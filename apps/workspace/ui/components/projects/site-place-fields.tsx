'use client'

import type { JSX } from 'react'
import { Badge } from '@/components/ui/badge'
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

export function SitePlaceFacts({ value, disabled, onEdit }: { value: SitePlace; disabled: boolean; onEdit: () => void }): JSX.Element {
  const t = useTranslations(projectsCopy)
  const country = SITE_COUNTRIES.find((entry) => entry === value.country)
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-2 text-[13px]" data-testid="create-project-site">
      {country && (
        <Badge variant="outline" className="rounded-control" data-testid="create-project-country">
          {t(`form.site.country.${country}`)}
        </Badge>
      )}
      {value.federalState && (
        <Badge variant="outline" className="rounded-control" data-testid="create-project-federal-state">
          {t(`form.site.state.${value.federalState}` as Parameters<typeof t>[0])}
        </Badge>
      )}
      <span className="text-muted-foreground">{t('form.site.decides')}</span>
      <Button type="button" variant="inline" className="touch-target ml-auto" data-attr="project-create-edit-place" onClick={onEdit} disabled={disabled}>
        {t('form.site.edit')}
      </Button>
    </div>
  )
}

const UNSET = 'unset'

export function SitePlaceFields({
  value,
  onChange,
  disabled,
}: {
  value: SitePlace
  onChange: (next: SitePlace) => void
  disabled: boolean
}): JSX.Element {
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
            <SelectTrigger id="create-project-country" data-testid="create-project-country">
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
            <SelectTrigger id="create-project-federal-state" data-testid="create-project-federal-state">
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
