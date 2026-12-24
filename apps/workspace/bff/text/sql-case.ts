import { sql, type SQL, type SQLWrapper } from 'drizzle-orm'

/** Under production's C locale a plain `lower()` leaves Ä, Ö and Ü as they are, and JavaScript's `toLowerCase()` does not. */
export const lowerLikeJs = (value: SQLWrapper): SQL => sql`lower(${value} COLLATE "und-x-icu")`

export const lowerAscii = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
