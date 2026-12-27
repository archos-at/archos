import type { Locale } from './config'
import { cadHighlight as de } from './dictionaries/de/cad-highlight'
import { cadHighlight as en } from './dictionaries/en/cad-highlight'

/** The words on the button that ends a highlight, for a server that tells the agent how it ends. */
export const highlightEnd: Record<Locale, string> = { en: en.end, de: de.end }
