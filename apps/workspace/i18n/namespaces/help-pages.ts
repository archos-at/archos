import { helpPages as en } from '../dictionaries/en/help-pages'
import { helpPages as de } from '../dictionaries/de/help-pages'
import { defineNamespace } from '../namespace'

/** What every feature and use case page says; `help` holds the words around them. */
export const helpPagesCopy = defineNamespace('helpPages', { en, de })
