import { v5 as uuidv5 } from 'uuid'

export interface AskedInTurn {
  turnId: string
  interactionId: string
}

/** The turn a reply starts, by the id the agent host gives it too. */
export const replyTurnId = (conversationId: string, { turnId, interactionId }: AskedInTurn): string =>
  uuidv5(`grid:reply:${conversationId}:${turnId}:${interactionId}`, uuidv5.URL)
