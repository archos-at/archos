import { AsyncLocalStorage } from 'node:async_hooks'
import { is } from 'drizzle-orm'
import { PgTransaction } from 'drizzle-orm/pg-core'
import type { DbExecutor } from './executor'

type Work = () => void
type Inside = <R>(body: () => Promise<R>) => Promise<R>

const open = new AsyncLocalStorage<Work[]>()

/** Runs `work` once the transaction `executor` belongs to has committed, never after a rollback; at once without one. */
export function afterCommit(executor: DbExecutor | undefined, work: Work): void {
  const due = is(executor, PgTransaction) ? open.getStore() : undefined
  if (due) due.push(work)
  else work()
}

async function gathering<T>(begin: (inside: Inside) => Promise<T>, committed: (due: Work[]) => void): Promise<T> {
  const due: Work[] = []
  const result = await begin((body) => open.run(due, body))
  committed(due)
  return result
}

export function committing<T>(begin: (inside: Inside) => Promise<T>): Promise<T> {
  return gathering(begin, (due) => due.forEach((work) => work()))
}

interface Nesting {
  savepoint(body: (nested: never) => unknown): Promise<unknown>
}

/** Work of a savepoint waits for the outermost commit, and goes with the savepoint when that one is rolled back. */
export function keepingSavepoints<C extends object>(connection: C): C {
  const nesting = connection as C & Nesting
  const savepoint = nesting.savepoint.bind(nesting)
  nesting.savepoint = (body) => {
    const outer = open.getStore()
    return gathering(
      (inside) => savepoint((nested) => inside(async () => body(keepingSavepoints<never>(nested)))),
      (due) => outer?.push(...due)
    )
  }
  return connection
}
