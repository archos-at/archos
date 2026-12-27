import { scrubDeep } from './posthog-scrub'

type Bag = Record<string, unknown>

interface ScrubbableEvent {
  event?: string
  properties?: Bag
  $set?: Bag
  $set_once?: Bag
}

export const scrubServerEvent = <T extends ScrubbableEvent | null>(event: T): T => {
  if (!event) return event
  try {
    const next: ScrubbableEvent = { ...event }
    if (event.properties) next.properties = scrubDeep(event.properties)
    if (event.$set) next.$set = scrubDeep(event.$set)
    if (event.$set_once) next.$set_once = scrubDeep(event.$set_once)
    return next as T
  } catch (error) {
    console.debug('[posthog] could not scrub event; sending it without properties', error)
    const emptied: ScrubbableEvent = { ...event, properties: {} }
    delete emptied.$set
    delete emptied.$set_once
    return emptied as T
  }
}
