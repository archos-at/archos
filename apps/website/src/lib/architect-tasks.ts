import data from '../data/architect-tasks.json'

export interface ArchitectTask {
  id: string
  measured: string[]
}

export const TASKS: ArchitectTask[] = data.tasks
export const NEVER_MEASURED = TASKS.filter((task) => task.measured.length === 0)

const monthsBetween = (first: string, last: string): string[] => {
  const [year, month] = first.split('-').map(Number)
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`
  return first === last ? [first] : [first, ...monthsBetween(next, last)]
}

export const MONTHS = monthsBetween(data.first, data.last)
export const measuredIn = (month: string): ArchitectTask[] => TASKS.filter((task) => task.measured.includes(month))
export const MEASURED_NOW = measuredIn(data.last)
