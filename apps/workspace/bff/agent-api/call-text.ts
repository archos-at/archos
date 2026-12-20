const MAX_CALL_CHARS = 2_000
const HIDDEN = /[\p{Cf}\p{Zl}\p{Zp}\u0085]/gu

export interface DoorCall {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

export function callText(call: DoorCall): string {
  const json = JSON.stringify({ name: call.name, input: call.input })
  return `call-operation ${json.replace(HIDDEN, (char) => `\\u${(char.codePointAt(0) as number).toString(16).padStart(4, '0')}`)}`
}

export const fitsOnALine = (call: DoorCall): boolean => callText(call).length <= MAX_CALL_CHARS
