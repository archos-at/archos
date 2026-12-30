import { withProductName } from '@/lib/brand'
import type { Locale } from './config'
import { createTranslator, type Translator } from './translate'

export interface Namespace<Messages extends object = object> {
  readonly name: string
  readonly messages: Readonly<Record<Locale, Messages>>
}

export function defineNamespace<const Name extends string, Messages extends object>(
  name: Name,
  messages: Record<Locale, Messages>,
): Namespace<Messages> & { readonly name: Name } {
  return { name, messages: withProductName(messages) }
}

/** The messages in any language that is loaded, for reading their keys: the browser holds only the active one. */
export function messagesInAnyLocale<Messages extends object>(namespace: Namespace<Messages>): Messages {
  return namespace.messages.en ?? namespace.messages.de
}

export function namespaceRoot(namespace: Namespace, locale: Locale): Record<string, object> {
  return { [namespace.name]: namespace.messages[locale] ?? messagesInAnyLocale(namespace) }
}

export function translatorFor(namespace: Namespace, locale: Locale, scope?: string): Translator {
  const path = scope ? `${namespace.name}.${scope}` : namespace.name
  return createTranslator(namespaceRoot(namespace, locale), path)
}
