import type { Translator } from '@/i18n/translate'
import { PLAN_CHECK_FOCUS, type PlanCheckFocus } from '@/lib/plan-checks/wire'

export const FOCUS_CHIPS = ['general', ...PLAN_CHECK_FOCUS] as const
export type FocusChip = (typeof FOCUS_CHIPS)[number]

const POINT_KEYS: Record<FocusChip, readonly string[]> = {
  general: ['a', 'b', 'c'],
  dimensions: ['a', 'b'],
  areas: ['a', 'b'],
  fire_escape: ['a', 'b'],
  accessibility: ['a', 'b'],
  openings: ['a', 'b'],
}

export const chipsOf = (focus: readonly PlanCheckFocus[]): FocusChip[] => (focus.length > 0 ? [...focus] : ['general'])

export function focusFromChips(previous: readonly PlanCheckFocus[], chips: readonly string[]): PlanCheckFocus[] {
  const picked = PLAN_CHECK_FOCUS.filter((key) => chips.includes(key))
  const pressedGeneral = chips.includes('general') && previous.length > 0
  return pressedGeneral ? [] : picked
}

export function defaultPoints(focus: readonly PlanCheckFocus[], t: Translator): string[] {
  return chipsOf(focus).flatMap((chip) => POINT_KEYS[chip].map((key) => t(`defaultPoints.${chip}.${key}`)))
}

export function defaultTitle(names: readonly string[], t: Translator): string {
  const stems = names.map((name) => name.replace(/\.[a-z0-9]{2,5}$/i, ''))
  if (stems.length <= 2) return t('dialog.defaultTitle', { names: stems.join(' · ') }).slice(0, 200)
  return t('dialog.defaultTitleMore', { first: stems[0], count: stems.length - 1 }).slice(0, 200)
}
