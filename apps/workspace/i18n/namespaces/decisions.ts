import { decisions as en } from '../dictionaries/en/decisions'
import { decisions as de } from '../dictionaries/de/decisions'
import { defineNamespace } from '../namespace'

export const decisionsCopy = defineNamespace('decisions', { en, de })
