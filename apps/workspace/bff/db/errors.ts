import { MAX_CAUSE_DEPTH, databaseUnavailableCode } from '../../workers/database-unavailable.js'

export { databaseUnavailableCode }

// oxlint-disable-next-line grid/no-restricted-syntax -- the one place the SQLSTATE is spelled
export const UNIQUE_VIOLATION = '23505'

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  return violates(error, UNIQUE_VIOLATION, constraint)
}

export function isInvalidUuidQueryError(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current; depth += 1) {
    const message = current instanceof Error ? current.message : ''
    if (/invalid input syntax for type uuid/i.test(message)) return true
    current = current instanceof Error ? current.cause : undefined
  }
  return false
}

export const FOREIGN_KEY_VIOLATION = '23503'

export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  return violates(error, FOREIGN_KEY_VIOLATION, constraint)
}

interface DatabaseError {
  readonly code: unknown
  readonly constraint_name?: unknown
}

function* databaseErrorsIn(error: unknown): Generator<DatabaseError> {
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current; depth += 1) {
    if (typeof current === 'object' && 'code' in current) yield current as DatabaseError
    current = current instanceof Error ? current.cause : undefined
  }
}

export function firstErrorCode(error: unknown): string | undefined {
  const code = databaseErrorsIn(error).next().value?.code
  return typeof code === 'string' ? code : undefined
}

function violates(error: unknown, sqlstate: string, constraint: string | undefined): boolean {
  const found = databaseErrorsIn(error).find(({ code }) => code === sqlstate)
  return found !== undefined && (constraint === undefined || found.constraint_name === constraint)
}

const DATA_EXCEPTION_CONSTRAINT_OR_LIMIT = /^(?:22|23|54)[0-9A-Z]{3}$/

/** The values themselves are what the database does not take, so the same statement without them goes through. */
export const refusesTheValues = (error: unknown): boolean =>
  databaseErrorsIn(error).some(({ code }) => DATA_EXCEPTION_CONSTRAINT_OR_LIMIT.test(String(code)))
