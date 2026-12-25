import type { DecisionView } from '@/lib/project-decisions/view'

export type DecisionAction = 'yes' | 'wrong' | 'unsure' | 'askAgain' | 'putRight' | 'answerAfterAll' | 'answer' | 'decide' | 'instead' | 'change' | 'withdraw' | 'history' | 'attach' | 'remind' | 'takeBack' | 'holdsAgain' | 'end' | 'stillHolds'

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
      ['putRight', may.putRight],
      ['askAgain', returned && may.remind],
      ['withdraw', may.withdraw && may.putRight],
      ['decide', may.decide],
      ['instead', mayRecord && decision.standing === 'outdated' && decision.nowHolds.length === 0],
      ['holdsAgain', may.takeBack && decision.standing === 'outdated'],
      ['end', may.stillHolds && may.outdate],
      ['stillHolds', may.stillHolds],
      ['change', change && !mine && !may.putRight],
      ['remind', may.remind && !returned],
    ]),
    rare: among([
      ['change', change && (mine || may.putRight)],
      ['answer', may.answer && !mine && !returned],
      ['answerAfterAll', may.answer && returned],
      ['takeBack', may.takeBack && decision.standing !== 'outdated'],
      ['withdraw', may.withdraw && !may.putRight],
    ]),
  }
}
