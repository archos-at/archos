export const NOT_RUN = 'Not run:'
export const NOT_FOUND = 'Not found:'
export const NOT_SAVED = 'Not saved:'
export const NOT_ALLOWED = 'Not allowed:'
export const FAILED_HERE = 'Failed on our side:'

export const NOTHING_CHANGED = 'Nothing was changed.'
export const MAYBE_CHANGED = 'It may have been saved all the same: read it again before you repeat the call.'
export const TRY_AGAIN = 'Try again; if it persists, report it.'

const FIRST_WORDS = [NOT_RUN, NOT_FOUND, NOT_SAVED, NOT_ALLOWED, FAILED_HERE] as const

export function firstWordsOf(status: number): string {
  if (status >= 500) return FAILED_HERE
  if (status === 401 || status === 403) return NOT_ALLOWED
  if (status === 404) return NOT_FOUND
  if (status === 412) return NOT_SAVED
  return NOT_RUN
}

export function withFirstWords(status: number, text: string): string {
  return FIRST_WORDS.some((words) => text.startsWith(words)) ? text : `${firstWordsOf(status)} ${text}`
}
