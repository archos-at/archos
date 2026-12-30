import { getActiveLocale } from './active-locale'
import { translatorFor, type Namespace } from './namespace'
import type { Translator } from './translate'

export { getActiveLocale }

export function getStoreTranslator(namespace: Namespace, scope?: string): Translator {
  return translatorFor(namespace, getActiveLocale(), scope)
}
