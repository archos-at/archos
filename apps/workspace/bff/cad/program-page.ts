export const CAD_PAGE_PATH = '/app/cad'
export const PROGRAM_LANGUAGE_PARAMETER = 'lang'

/** What the CAD program's own menu can ask for, beside opening the palette. */
export const PROGRAM_TASKS = ['lists', 'stamps', 'check'] as const
export type ProgramTask = (typeof PROGRAM_TASKS)[number]
export const PROGRAM_TASK_PARAMETER = 'task'

export const programTaskOf = (value: unknown): ProgramTask | null => PROGRAM_TASKS.find((task) => task === value) ?? null
