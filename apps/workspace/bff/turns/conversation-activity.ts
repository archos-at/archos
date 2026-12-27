export type UnseenEnd = 'answered' | 'failed'
export type ConversationActivity = 'working' | 'waiting' | UnseenEnd

/** The chat goes no further without the person: it asked something, or its answer broke off. */
export const isYourTurn = (activity: ConversationActivity | null | undefined): boolean => activity === 'waiting' || activity === 'failed'
