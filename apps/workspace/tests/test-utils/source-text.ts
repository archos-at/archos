const ESCAPE = /\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2})|(\r?\n)|([\s\S]))/gi
const LAST_CODE_POINT = 0x10ffff

function meant(_: string, braced?: string, four?: string, two?: string, lineEnd?: string, plain = ''): string {
  if (lineEnd !== undefined) return ''
  const hex = braced ?? four ?? two
  if (hex === undefined) return /[bfnrtv]/.test(plain) ? ' ' : plain
  const point = Number.parseInt(hex, 16)
  return point > LAST_CODE_POINT ? '' : String.fromCodePoint(point)
}

export function asWrittenAndAsRead(source: string): string {
  return source.includes('\\') ? `${source}\n${source.replace(ESCAPE, meant)}` : source
}
