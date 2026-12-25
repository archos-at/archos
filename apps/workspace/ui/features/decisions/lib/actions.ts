import type { DecisionView } from '@/lib/project-decisions/view'

export type DecisionAction = 'yes' | 'wrong' | 'unsure' | 'askAgain' | 'answerAfterAll' | 'answer' | 'decide' | 'instead' | 'change' | 'withdraw' | 'history' | 'attach' | 'remind' | 'takeBack'

export interface OfferedActions {
  /** What somebody comes for, as buttons. The first is the likely one. */
  next: DecisionAction[]
  /** What is rare, behind the menu. */
  rare: DecisionAction[]
}

export const mayDecideAnew = ({ standing }: DecisionView, mayRecord: boolean): boolean => mayRecord && standing === 'confirmed'
export const mayPutRight = ({ may }: DecisionView): boolean => may.correct || may.sort || may.replace

export function offeredActions(decision: DecisionView, mayRecord: boolean): OfferedActions {
  const { may, waitsForMe } = decision
  const returned = decision.returnedAt !== null
  const mine = waitsForMe && may.answer && !returned
  const change = mayDecideAnew(decision, mayRecord) || mayPutRight(decision)
  const among = (offered: readonly (readonly [DecisionAction, boolean])[]): DecisionAction[] => offered.flatMap(([action, may]) => (may ? [action] : []))
  return {
    next: among([
      ['yes', mine],
      ['wrong', mine],
      ['unsure', mine && may.unsure],
      ['askAgain', returned && may.remind],
      ['decide', may.decide],
      ['instead', mayRecord && decision.standing === 'outdated'],
      ['change', change && !mine],
      ['remind', may.remind && !returned],
    ]),
    rare: among([
      ['change', change && mine],
      ['answer', may.answer && !mine && !returned],
      ['answerAfterAll', may.answer && returned],
      ['takeBack', may.takeBack],
      ['withdraw', may.withdraw],
    ]),
  }
}
