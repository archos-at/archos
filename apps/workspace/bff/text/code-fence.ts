export interface CodeFence {
  char: string
  length: number
}

export interface CodeFenceOptions {
  math?: boolean
  maxIndent?: number
}

const OPENER = /^([ \t]*)(`{3,}|~{3,}|\${2,})(.*)$/
const CLOSER = /^([ \t]*)(`{3,}|~{3,}|\${2,})[ \t]*$/

const indentOk = (indent: string, maxIndent: number | undefined): boolean =>
  maxIndent === undefined || indent.length <= maxIndent

export function openingCodeFence(line: string, options: CodeFenceOptions = {}): CodeFence | null {
  const match = OPENER.exec(line)
  if (!match || !indentOk(match[1], options.maxIndent)) return null
  const marker = match[2]
  const char = marker[0]
  if (char === '$' && !options.math) return null
  if (char !== '~' && match[3].includes(char)) return null
  return { char, length: marker.length }
}

export function closesCodeFence(line: string, fence: CodeFence, options: CodeFenceOptions = {}): boolean {
  const match = CLOSER.exec(line)
  return (
    match !== null && indentOk(match[1], options.maxIndent) && match[2][0] === fence.char && match[2].length >= fence.length
  )
}

export function fencedBlock(text: string, info = 'text'): string {
  const longestRun = Math.max(0, ...Array.from(text.matchAll(/`+/g), (match) => match[0].length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))
  return `${fence}${info}\n${text}\n${fence}`
}

export interface Stretch {
  readonly code: boolean
  readonly text: string
}

export function stretchesOf(source: string, options: CodeFenceOptions = {}): Stretch[] {
  const stretches: { code: boolean; lines: string[] }[] = []
  let fence: CodeFence | null = null
  const add = (code: boolean, line: string) => {
    const last = stretches[stretches.length - 1]
    if (last?.code === code) last.lines.push(line)
    else stretches.push({ code, lines: [line] })
  }
  for (const line of source.split('\n')) {
    if (fence) {
      add(true, line)
      if (closesCodeFence(line, fence, options)) fence = null
      continue
    }
    fence = openingCodeFence(line.replace(/^([ \t]*)[-*+] /, '$1  '), options)
    add(fence !== null, line)
  }
  return stretches.map(({ code, lines }) => ({ code, text: lines.join('\n') }))
}
