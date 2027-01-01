import { numbersOf, wordsOf, YEAR } from './likely-project'
import type { FolderToLink } from './wire'

const isDate = (year: number, month: number, day: number): boolean => year >= 1900 && year < 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31
const part = (digits: string, from: number, to: number): number => Number(digits.slice(from, to))

/** `2024-03-12 Meeting`, `240312 Photos`, `2024-03`: what lies inside a project is sorted by days and months. */
function isDay(digits: string): boolean {
  if (digits.length === 8) return isDate(part(digits, 0, 4), part(digits, 4, 6), part(digits, 6, 8)) || isDate(part(digits, 4, 8), part(digits, 2, 4), part(digits, 0, 2))
  if (digits.length !== 6) return false
  return isDate(part(digits, 0, 4), part(digits, 4, 6), 1) || isDate(2000 + part(digits, 0, 2), part(digits, 2, 4), part(digits, 4, 6)) || isDate(2000 + part(digits, 4, 6), part(digits, 2, 4), part(digits, 0, 2))
}

export const isYear = (name: string): boolean => YEAR.test(name.trim())

const DATED = /(?<!\d)(?:19|20)\d{2}-\d{2}-\d{2}(?!\d)/
const YEARS = /(?<!\d)(?:19|20)\d{2}\s*[-–_/]\s*(?:19|20)\d{2}(?!\d)/g
export const carriesProjectNumber = (name: string): boolean => !DATED.test(name) && numbersOf(name.replace(YEARS, ' ')).some((digits) => !isDay(digits))

/** `2024-07 Lindengasse`: an office counts its projects within a year, which up to twelve looks like a month. */
const COUNTED_IN_YEAR = /^\s*(?:19|20)\d{2}[-_./ ]\d{2}[\s_.-]+(\p{L}.*)$/u
const isCountedInYear = (name: string): boolean => COUNTED_IN_YEAR.test(name)

export const isNumbered = (name: string): boolean => carriesProjectNumber(name) || isCountedInYear(name)

const PROJECTS = new Set(['projekte', 'projects', 'projets', 'progetti', 'proyectos', 'projecten', 'projekty', 'projektek', 'projekti'])
export const namesProjects = (name: string): boolean => wordsOf(name).some((word) => PROJECTS.has(word))

export const isOfOneProject = (name: string): boolean => /^\s*\d/.test(name) && isNumbered(name) && !namesProjects(name)

const FEWEST = 2
const LIKELY_ENOUGH = 0.5

/** Months sort one kind of thing again and again, `2024-03 Meeting`, `2024-04 Meeting`; projects are called differently. */
function countsProjects(names: readonly string[]): boolean {
  const called = names.map((name) => wordsOf(COUNTED_IN_YEAR.exec(name)?.[1] ?? '').join(' '))
  return names.some(carriesProjectNumber) || (new Set(called).size >= FEWEST && new Set(called).size * 2 > called.length)
}

type Seen = Pick<FolderToLink, 'name' | 'likely' | 'linkedTo'>

function otherProjectsAmong(folder: Seen, inside: readonly Seen[]): number {
  const own = new Set(folder.likely.map(({ projectId }) => projectId))
  const found = inside.flatMap(({ likely: [best], linkedTo }) => (linkedTo.length > 0 ? linkedTo : best && best.score >= LIKELY_ENOUGH ? [best] : []))
  return new Set(found.map(({ projectId }) => projectId).filter((id) => !own.has(id))).size
}

export function sortsProjects(folder: Seen, inside: readonly Seen[]): boolean {
  if (inside.length === 0 || isOfOneProject(folder.name)) return false
  if (isYear(folder.name) || inside.some(({ name }) => namesProjects(name))) return true
  if (inside.length >= FEWEST && namesProjects(folder.name)) return true
  if (otherProjectsAmong(folder, inside) >= FEWEST) return true
  const names = inside.map(({ name }) => name)
  const counted = names.filter(isCountedInYear)
  const isProject = countsProjects(counted) ? isNumbered : carriesProjectNumber
  const telling = names.filter((name) => isYear(name) || isProject(name)).length
  return telling >= FEWEST && telling * 2 >= names.length
}
