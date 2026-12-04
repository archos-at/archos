import { planChecks as en } from '../dictionaries/en/plan-checks'
import { planChecks as de } from '../dictionaries/de/plan-checks'
import { defineNamespace } from '../namespace'

export const planChecksCopy = defineNamespace('planChecks', { en, de })
