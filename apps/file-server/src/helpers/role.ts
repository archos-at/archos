/** The marker in a helper's environment. Arguments cannot carry it: a single executable shifts them, and a helper that took itself for the program would start another one. */
export const HELPER_MARK = 'FILE_SERVER_HELPER'
export const ROLES = ['look', 'extract'] as const
export type Role = (typeof ROLES)[number]

export const markedAs = (): string | undefined => process.env[HELPER_MARK]
export const isHelper = (): boolean => markedAs() !== undefined

export interface Task {
  id: number
  name: string
  args: unknown
}

export type Told =
  | { ready: true }
  | { id: number; phase: string }
  | { id: number; result: unknown }
  | { id: number; error: { code: string; message: string; expected: boolean } }

export type Handler = (args: never, tell: (phase: string) => void) => unknown
