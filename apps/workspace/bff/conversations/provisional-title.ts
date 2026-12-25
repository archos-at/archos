const PROVISIONAL_TITLE_LENGTH = 50

/** What a chat is called until it has a name of its own: the start of its first question. */
export function provisionalTitle(text: string): string {
  const line = text.split('\n').map((part) => part.trim()).find((part) => part.length > 0) ?? ''
  const words = line.replace(/\s+/g, ' ')
  return words.length <= PROVISIONAL_TITLE_LENGTH ? words : `${words.slice(0, PROVISIONAL_TITLE_LENGTH).trimEnd()}…`
}
