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

/** As JSON on one line, with what nobody would see in it written out. */
export function jsonText(value: unknown): string {
  return JSON.stringify(value).replace(HIDDEN, (char) => `\\u${(char.codePointAt(0) as number).toString(16).padStart(4, '0')}`)
}

export function callText(call: DoorCall): string {
  return `${toolForCall(call.name, call.input)} ${jsonText({ name: call.name, input: call.input })}`
}

export const fitsOnALine = (call: DoorCall): boolean => callText(call).length <= MAX_CALL_CHARS
