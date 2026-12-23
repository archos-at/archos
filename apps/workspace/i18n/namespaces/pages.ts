import { pages as en } from '../dictionaries/en/pages'
import { pages as de } from '../dictionaries/de/pages'
import { defineNamespace } from '../namespace'

export const pagesCopy = defineNamespace('pages', { en, de })
