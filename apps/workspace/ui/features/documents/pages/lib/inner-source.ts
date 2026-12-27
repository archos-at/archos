const FENCED = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\1\s*$/
const FORMULA = /^\$\$\n?([\s\S]*?)\n?\$\$\s*$/

export const formulaIn = (source: string): string | null => FORMULA.exec(source)?.[1] ?? null

export const innerSource = (source: string): string => FENCED.exec(source)?.[2] ?? formulaIn(source) ?? source
