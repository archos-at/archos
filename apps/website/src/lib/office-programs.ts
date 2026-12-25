import data from '../data/office-programs.json'
import { localePath, type Locale, type RouteKey } from '../i18n/paths'
import identity from './identity'

export type OfficeTask = 'law-at' | 'law-de' | 'documents' | 'dwg' | 'model-check' | 'plan-comparison' | 'rendering' | 'tendering' | 'writing'

interface Coverage {
  source?: string
  page?: string
  limited?: boolean
}

export interface OfficeProgram {
  id: string
  name?: string
  maker?: string
  does: Partial<Record<OfficeTask, Coverage>>
}

export const OFFICE_TASKS = data.tasks as OfficeTask[]
export const PROGRAMS: OfficeProgram[] = data.programs
export const COMPARED_ON = data.asOf

const OWN = 'own'
const LAWS = OFFICE_TASKS.filter((task) => task.startsWith('law-'))

export const isOwn = (program: OfficeProgram): boolean => program.id === OWN
export const programName = (program: OfficeProgram): string => program.name ?? identity.name
export const covers = (program: OfficeProgram, task: OfficeTask): boolean => program.does[task] !== undefined
export const coveredTasks = (program: OfficeProgram): number => Object.keys(program.does).length
export const programsFor = (task: OfficeTask): OfficeProgram[] => PROGRAMS.filter((program) => covers(program, task))
export const programsWithEveryLaw = (): OfficeProgram[] => PROGRAMS.filter((program) => LAWS.every((task) => covers(program, task)))

export function evidenceOf(program: OfficeProgram, task: OfficeTask, locale: Locale): { href: string; limited: boolean } {
  const { source, page, limited = false } = program.does[task] ?? {}
  const href = source ?? (page && localePath(page as RouteKey, locale))
  if (!href) throw new Error(`${program.id} has no evidence for ${task}`)
  return { href, limited }
}
