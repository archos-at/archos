import type { Translator } from '@/i18n'

/** Everything that must hold before a model's new state goes to its project, each set by one press a person sees. */
export interface CopyConditions {
  saidYesInProgram: boolean
  officeOn: boolean
  modelOn: boolean
}

export const sendsNewStates = ({ saidYesInProgram, officeOn, modelOn }: CopyConditions): boolean => saidYesInProgram && officeOn && modelOn

const PRESS_OF: Readonly<Record<keyof CopyConditions, string>> = {
  saidYesInProgram: 'sharing.share',
  officeOn: 'office.copies.switch',
  modelOn: 'sharing.switch',
}

export const COPY_CONDITIONS = Object.keys(PRESS_OF) as readonly (keyof CopyConditions)[]

/** The one sentence of when a model is copied, naming each condition by its press; `t` translates the CAD words. */
export const copyRule = (t: Translator): string =>
  t('office.copies.rule', Object.fromEntries(COPY_CONDITIONS.map((condition) => [condition, t(PRESS_OF[condition])])))
