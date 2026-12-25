import { sql, type SQL, type SQLWrapper } from 'drizzle-orm'

/** Under production's C locale a plain `lower()` leaves Ä, Ö and Ü as they are, and JavaScript's `toLowerCase()` does not. */
export const lowerLikeJs = (value: SQLWrapper): SQL => sql`lower(${value} COLLATE "und-x-icu")`

const lowerAscii = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

/** What a plain `lower()` makes of the text as typed, in small letters, in capitals and with capitalised words, for a column indexed by `lower()`. */
export const lowerSpellings = (text: string): string[] => {
  const small = text.toLowerCase()
  const capitalised = small.replace(/(?<!\p{L})\p{L}/gu, (letter) => letter.toUpperCase())
  return [...new Set([small, lowerAscii(text), lowerAscii(text.toUpperCase()), lowerAscii(capitalised)])]
}
