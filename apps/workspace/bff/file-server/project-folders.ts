import { numbersOf, YEAR } from './likely-project'

const isDate = (year: number, month: number, day: number): boolean => year >= 1900 && year < 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31
const part = (digits: string, from: number, to: number): number => Number(digits.slice(from, to))

/** `2024-03-12 Meeting`, `240312 Photos`, `2024-03`: what lies inside a project is sorted by days and months. */
function isDay(digits: string): boolean {
  if (digits.length === 8) return isDate(part(digits, 0, 4), part(digits, 4, 6), part(digits, 6, 8)) || isDate(part(digits, 4, 8), part(digits, 2, 4), part(digits, 0, 2))
  if (digits.length !== 6) return false
  return isDate(part(digits, 0, 4), part(digits, 4, 6), 1) || isDate(2000 + part(digits, 0, 2), part(digits, 2, 4), part(digits, 4, 6)) || isDate(2000 + part(digits, 4, 6), part(digits, 2, 4), part(digits, 0, 2))
}

export const isYear = (name: string): boolean => YEAR.test(name.trim())

export const carriesProjectNumber = (name: string): boolean => numbersOf(name).some((digits) => !isDay(digits))

const FEWEST = 2

/** Whether a folder only sorts projects, told by what lies in it. A year always does; any other where most folders in it are years or carry a project's number. */
export function sortsProjects(name: string, inside: readonly string[]): boolean {
  if (inside.length === 0 || carriesProjectNumber(name)) return false
  if (isYear(name)) return true
  const telling = inside.filter((one) => isYear(one) || carriesProjectNumber(one)).length
  return telling >= FEWEST && telling * 2 >= inside.length
}
