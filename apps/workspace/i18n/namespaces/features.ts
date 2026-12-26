import { features as en } from '../dictionaries/en/features'
import { features as de } from '../dictionaries/de/features'
import { defineNamespace } from '../namespace'

export const featuresCopy = defineNamespace('features', { en, de })
