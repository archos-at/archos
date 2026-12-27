import { help as en } from '../dictionaries/en/help'
import { help as de } from '../dictionaries/de/help'
import { defineNamespace } from '../namespace'

export const helpCopy = defineNamespace('help', { en, de })
