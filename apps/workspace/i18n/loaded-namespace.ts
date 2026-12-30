import { withProductName } from '@/lib/brand'
import { getActiveLocale } from './active-locale'
import type { Locale } from './config'
import type { Namespace } from './namespace'

interface Loadable {
  has: (locale: Locale) => boolean
  load: (locale: Locale) => Promise<void>
}

const loadables = new Set<Loadable>()

/** What `defineNamespace` becomes in the browser (`scripts/active-locale-loader.cjs`): the active language is there once the module is, another one after `loadLocale`. */
export async function defineLoadedNamespace<const Name extends string, Messages extends object>(
  name: Name,
  load: Record<Locale, () => Promise<Messages>>
): Promise<Namespace<Messages> & { readonly name: Name }> {
  const messages: Partial<Record<Locale, Messages>> = {}
  const loadable: Loadable = {
    has: (locale) => messages[locale] !== undefined,
    load: async (locale) => {
      messages[locale] = withProductName(await load[locale]())
    },
  }
  loadables.add(loadable)
  await loadable.load(getActiveLocale())
  return { name, messages: messages as Record<Locale, Messages> }
}

const lacking = (locale: Locale): Loadable[] => [...loadables].filter((loadable) => !loadable.has(locale))

/** Loads what the open page still lacks in `locale`; null when nothing is missing. */
export function loadLocale(locale: Locale): Promise<void> | null {
  const missing = lacking(locale)
  if (missing.length === 0) return null
  return Promise.all(missing.map((loadable) => loadable.load(locale))).then(() => loadLocale(locale) ?? undefined)
}
