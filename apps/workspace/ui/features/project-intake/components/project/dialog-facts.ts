import type { GeocodeResult } from '@/lib/geocoding/types'
import type { IntakeView, Suggestion } from '@/lib/project-intake/types'

export const ADDRESS_KEY = 'site_address'
export const FEDERAL_STATE_KEY = 'federal_state'
export const COUNTRY_KEY = 'country'
export const DESCRIPTION_KEY = 'context_description'

export type AddressCheck = 'register' | 'map' | 'typed'

export interface DialogFacts {
  address: string | null
  addressCheck: AddressCheck | null
  registerDate: string | null
  registerAddressId: string | null
  municipality: string | null
  federalState: string | null
  federalStateSuggested: boolean
  description: string | null
}

function profileItem(view: IntakeView, key: string): Suggestion | null {
  for (const group of view.groups) {
    const item = group.items.find((entry) => entry.key === key)
    if (item) return item
  }
  return view.contradictions.find((entry) => entry.key === key) ?? null
}

const text = (item: Suggestion | null): string | null => {
  const value = item?.display.trim()
  return value ? value : null
}

type AddressCheckFacts = Pick<DialogFacts, 'addressCheck' | 'registerDate' | 'registerAddressId'>

function addressCheckOf(item: Suggestion | null, fromHit: boolean): AddressCheckFacts {
  const register = item?.evidence.find((evidence) => evidence.kind === 'register')
  if (register) return { addressCheck: 'register', registerDate: register.referenceDate, registerAddressId: register.addressId }
  const mapped = item ? item.evidence.some((evidence) => evidence.kind === 'geocoder') : fromHit
  return { addressCheck: mapped ? 'map' : 'typed', registerDate: null, registerAddressId: null }
}

export function dialogFacts(view: IntakeView): DialogFacts {
  const location: GeocodeResult | null = view.location
  const addressItem = profileItem(view, ADDRESS_KEY)
  const address = text(addressItem) ?? location?.label ?? null
  const fromHit = location !== null && address === location.label
  const federalStateItem = profileItem(view, FEDERAL_STATE_KEY)
  const check: AddressCheckFacts = address ? addressCheckOf(addressItem, fromHit) : { addressCheck: null, registerDate: null, registerAddressId: null }
  return {
    address,
    ...check,
    municipality: check.addressCheck === 'register' ? view.readingProgress.site.municipality : fromHit ? location.municipality : null,
    federalState: text(federalStateItem) ?? (fromHit ? location.state : null),
    federalStateSuggested: federalStateItem?.state === 'suggested',
    description: text(profileItem(view, DESCRIPTION_KEY)) ?? view.description,
  }
}
