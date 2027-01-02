import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'

const waiting = new AsyncLocalStorage<true>()

/** Every question to the CAD program asked in here goes before those an agent asked, in the order they were asked. */
export const whilePersonWaits = <T>(answerClick: () => Promise<T>): Promise<T> => waiting.run(true, answerClick)

export const personIsWaiting = (): boolean => waiting.getStore() === true
