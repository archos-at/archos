import { AsyncLocalStorage } from 'node:async_hooks'
import { is } from 'drizzle-orm'
import { PgTransaction } from 'drizzle-orm/pg-core'
import type { DbExecutor } from './executor'

interface OpenTransaction {
  due: (() => void)[]
}

const open = new AsyncLocalStorage<OpenTransaction>()

/** Runs `work` once the transaction `executor` belongs to has committed, never after a rollback; at once without one. */
export function afterCommit(executor: DbExecutor | undefined, work: () => void): void {
  const transaction = is(executor, PgTransaction) ? open.getStore() : undefined
  if (transaction) transaction.due.push(work)
  else work()
}

export async function committing<T>(begin: (inside: <R>(body: () => Promise<R>) => Promise<R>) => Promise<T>): Promise<T> {
  const transaction: OpenTransaction = { due: [] }
  const result = await begin((body) => open.run(transaction, body))
  for (const work of transaction.due) work()
  return result
}
