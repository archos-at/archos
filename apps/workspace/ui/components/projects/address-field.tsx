'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { BadgeCheck, MapPin, Signpost } from 'lucide-react'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Listbox, ListboxOption } from '@/components/ui/listbox'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { createGeocodingClient, type GeocodingClient } from '@/lib/geocoding/client'
import type { GeocodeResult } from '@/lib/geocoding/types'
import { MAX_ADDRESS_LENGTH } from '@/lib/projects/create-project-schema'
import { createSameAddressClient, type SameAddressClient } from '@/lib/projects/same-address-client'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { SiteCandidate } from '@/lib/site-resolution/wire'
import { searchAddress, type AddressOption } from './address-search'
import { withEditedUnit } from './address-unit'
import { SameAddressNotice } from './same-address-notice'
import { SiteCheck } from './site-check'

export const ADDRESS_SEARCH_DEBOUNCE_MS = 250
const MIN_QUERY_LENGTH = 3

let geocoderKnownOff = false
let registerKnownOff = false

export function forgetGeocoderAnswer(): void {
  geocoderKnownOff = false
  registerKnownOff = false
}

type SearchStatus = 'idle' | 'waiting' | 'searching' | 'done'

export function placeLine(place: Pick<GeocodeResult, 'municipality' | 'state'>): string {
  return [place.municipality, place.state].filter(Boolean).join(' · ')
}

export function sitePlaceLine(site: SiteCandidate): string {
  return [site.municipality.name, site.state?.name].filter(Boolean).join(' · ')
}

export interface AddressValue {
  text: string
  place: GeocodeResult | null
  site?: SiteCandidate | null
}

function optionKey(option: AddressOption): string {
  if (option.kind === 'address') return option.site.addressId
  if (option.kind === 'street') return `${option.street.streetName}-${option.street.postcode}-${option.street.municipality}`
  return `${option.place.label}-${option.place.lat}-${option.place.lon}`
}

function optionLines(option: AddressOption): { label: string; line: string } {
  if (option.kind === 'address') return { label: option.site.label, line: sitePlaceLine(option.site) }
  if (option.kind === 'street') {
    const { street } = option
    return { label: street.streetName, line: [`${street.postcode} ${street.municipality}`, street.state].filter(Boolean).join(' · ') }
  }
  return { label: option.place.label, line: placeLine(option.place) }
}

const OPTION_ICON = { address: BadgeCheck, street: Signpost, map: MapPin } as const

async function recheck(sites: SiteResolutionClient, query: string, signal: AbortSignal): Promise<SiteCandidate | null> {
  try {
    const resolution = await sites.resolve(query, { signal })
    return resolution && resolution !== 'off' && resolution.status === 'verified' ? resolution.site : null
  } catch {
    return null
  }
}

export interface AddressFieldProps {
  value: AddressValue
  onChange: (value: AddressValue) => void
  disabled?: boolean
  client?: GeocodingClient
  sameAddressClient?: SameAddressClient
  siteClient?: SiteResolutionClient
}

export function AddressField({
  value,
  onChange,
  disabled = false,
  client,
  sameAddressClient,
  siteClient,
}: AddressFieldProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const id = useId()
  const listId = `${id}-list`
  const geocoder = useRef<GeocodingClient>(client ?? createGeocodingClient())
  const sameAddress = useRef<SameAddressClient>(sameAddressClient ?? createSameAddressClient())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const caret = useRef<number | null>(null)

  const [mapOff, setMapOff] = useState(geocoderKnownOff)
  const [registerOff, setRegisterOff] = useState(registerKnownOff || !siteClient)
  const searchOff = mapOff && registerOff
  const [results, setResults] = useState<AddressOption[]>([])
  const [touched, setTouched] = useState(false)
  const [status, setStatus] = useState<SearchStatus>('idle')
  const [open, setOpen] = useState(false)
  const picked = useRef<SiteCandidate | null>(null)
  const [active, setActive] = useState(-1)
  const [attribution, setAttribution] = useState<string | null>(null)
  const [streetPicked, setStreetPicked] = useState(false)

  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return
    input.current.focus()
    input.current.setSelectionRange(caret.current, caret.current)
    caret.current = null
  })

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    inFlight.current?.abort()
    inFlight.current = null
  }, [])
  useEffect(() => cancel, [cancel])

  const search = useCallback(
    async (query: string, text: string) => {
      const controller = new AbortController()
      inFlight.current = controller
      setStatus('searching')
      const final = await searchAddress(query, { geocoder: geocoder.current, sites: siteClient, registerOff, mapOff }, controller.signal, (answer) => {
        if (answer.registerOff && siteClient) registerKnownOff = true
        if (answer.mapOff) geocoderKnownOff = true
        setRegisterOff(answer.registerOff)
        setMapOff(answer.mapOff)
        setResults(answer.options)
        setAttribution(answer.attribution)
        setActive(answer.options.length > 0 ? 0 : -1)
        setStatus(answer.pending ? 'searching' : answer.registerOff && answer.mapOff ? 'idle' : 'done')
      })
      if (controller.signal.aborted || !siteClient || final.registerOff || !/\d/.test(query)) return
      const site = await recheck(siteClient, query, controller.signal)
      if (!site || controller.signal.aborted) return
      picked.current = site
      onChange({ text, place: null, site })
    },
    [siteClient, registerOff, mapOff, onChange]
  )

  const onInput = (next: string): void => {
    cancel()
    const base = value.site ?? picked.current
    const kept = base ? withEditedUnit(base, next) : null
    onChange({ text: next, place: null, site: kept })
    setTouched(true)
    setStreetPicked(false)
    setActive(-1)
    if (kept || searchOff || next.trim().length < MIN_QUERY_LENGTH) {
      setResults([])
      setStatus('idle')
      return
    }
    setOpen(true)
    setStatus('waiting')
    timer.current = setTimeout(() => void search(next.trim(), next), ADDRESS_SEARCH_DEBOUNCE_MS)
  }

  const choose = (option: AddressOption): void => {
    cancel()
    if (option.kind === 'street') {
      caret.current = option.street.caret
      onChange({ text: option.street.fill, place: null, site: null })
    } else if (option.kind === 'address') {
      picked.current = option.site
      onChange({ text: option.site.label, place: null, site: option.site })
    }
    else onChange({ text: option.place.label, place: option.place, site: null })
    setStreetPicked(option.kind === 'street')
    setResults([])
    setStatus('idle')
    setOpen(false)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape' && open && results.length > 0) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      return
    }
    if (results.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActive((index) => (index + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActive((index) => (index <= 0 ? results.length - 1 : index - 1))
    } else if (event.key === 'Enter' && open && active >= 0) {
      event.preventDefault()
      choose(results[active])
    }
  }

  const listed = open && results.length > 0
  const searching = status === 'waiting' || status === 'searching'
  const chosen = value.place
  const checked = value.site ?? null
  const fromRegister = results.some((option) => option.kind !== 'map')
  const fromMap = results.some((option) => option.kind === 'map')

  return (
    <Field>
      <FieldLabel htmlFor={`${id}-input`}>{t('form.addressLabel')}</FieldLabel>
      <div className="relative">
        <Input
          ref={input}
          id={`${id}-input`}
          role={searchOff ? undefined : 'combobox'}
          aria-label={t('form.addressLabel')}
          aria-expanded={searchOff ? undefined : listed}
          aria-controls={searchOff ? undefined : listId}
          aria-autocomplete={searchOff ? undefined : 'list'}
          aria-activedescendant={listed && active >= 0 ? `${id}-option-${active}` : undefined}
          autoComplete="street-address"
          value={value.text}
          maxLength={MAX_ADDRESS_LENGTH}
          placeholder={t('form.addressPlaceholder')}
          disabled={disabled}
          onChange={(event) => onInput(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          data-testid="create-project-address"
        />
        {searching && (
          <Spinner className="absolute top-1/2 right-3 size-4 -translate-y-1/2" aria-label={t('form.address.searching')} />
        )}
        {listed && (
          <div
            className="bg-popover text-popover-foreground absolute inset-x-0 top-full z-20 mt-1.5 rounded-surface p-1 shadow-lg"
            data-testid="create-project-address-suggestions"
          >
            <Listbox
              id={listId}
              aria-label={t('form.address.suggestions')}
              className="rounded-none border-0 p-0 shadow-none"
            >
              {results.map((option, index) => {
                const { label, line } = optionLines(option)
                const Icon = OPTION_ICON[option.kind]
                return (
                  <ListboxOption
                    key={optionKey(option)}
                    id={`${id}-option-${index}`}
                    active={index === active}
                    onChoose={() => choose(option)}
                    className="flex-row items-center justify-start gap-2.5 py-2"
                    data-source={option.kind === 'map' ? 'map' : 'register'}
                    data-kind={option.kind}
                  >
                    <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{label}</span>
                      {line && <span className="text-muted-foreground truncate text-xs">{line}</span>}
                    </span>
                  </ListboxOption>
                )
              })}
            </Listbox>
            {fromMap && (
              <p className="text-warning border-border mt-1 border-t px-2.5 pt-2 text-xs" data-testid="create-project-address-not-official">
                {t('form.address.notOfficial')}
              </p>
            )}
            <p className="text-muted-foreground border-border mt-1 border-t px-2.5 pt-2 pb-1.5 text-xs">
              {t('form.address.keepTyped')}
            </p>
            {/* Register hits quote the register's licence line; map hits are OpenStreetMap data, whose licence (ODbL) asks for its own. */}
            <p className="text-muted-foreground px-2.5 pb-1 text-xs" data-testid="create-project-address-attribution">
              {fromRegister && attribution ? attribution : t('form.address.attribution')}
            </p>
          </div>
        )}
      </div>
      {streetPicked && !checked && (
        <FieldDescription data-testid="create-project-address-add-number">{t('form.address.addNumber')}</FieldDescription>
      )}
      {checked && (
        <FieldDescription className="flex flex-col items-start gap-1" data-testid="create-project-address-site">
          {sitePlaceLine(checked) && (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              {sitePlaceLine(checked)}
            </span>
          )}
          <SiteCheck check="register" site={checked} />
        </FieldDescription>
      )}
      {!checked && touched && siteClient && !registerOff && value.text.trim() !== '' && (
        <FieldDescription data-testid="create-project-address-check">
          <SiteCheck check={chosen ? 'map' : 'typed'} />
        </FieldDescription>
      )}
      {chosen && placeLine(chosen) && (
        <FieldDescription className="flex items-center gap-1.5" data-testid="create-project-address-place">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          {placeLine(chosen)}
        </FieldDescription>
      )}
      {chosen && <SameAddressNotice place={chosen} client={sameAddress.current} />}
    </Field>
  )
}
