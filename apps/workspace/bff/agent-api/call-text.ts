import { AsyncLocalStorage } from 'node:async_hooks'
import { CLASS_TOOLS, classOfCall } from './operation-class'

const MAX_CALL_CHARS = 2_000
const HIDDEN = /[\p{Cf}\p{Zl}\p{Zp}\u0085]/gu

export interface DoorCall {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

const oneCallTool = new AsyncLocalStorage<boolean>()

/** For a connection that lists `call-operation` for everything: the calls printed inside name that tool. */
export function namingOneTool<T>(run: () => T): T {
  return oneCallTool.run(true, run)
}

export function toolForCall(name: string, input: unknown): string {
  return oneCallTool.getStore() ? 'call-operation' : CLASS_TOOLS[classOfCall(name, input)]
}

export function callText(call: DoorCall): string {
  const json = JSON.stringify({ name: call.name, input: call.input })
  return `${toolForCall(call.name, call.input)} ${json.replace(HIDDEN, (char) => `\\u${(char.codePointAt(0) as number).toString(16).padStart(4, '0')}`)}`
}

export const fitsOnALine = (call: DoorCall): boolean => callText(call).length <= MAX_CALL_CHARS
