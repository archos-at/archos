/** Wherever a reader of any language may start a new line: JavaScript’s own white space leaves the last few out. */
const LINE_BREAK = /\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/
const WHITE_SPACE = /[\s\u001c-\u001f\u0085]+/g

export const linesOf = (text: string): string[] => text.split(LINE_BREAK)
export const onOneLine = (text: string): string => text.replace(WHITE_SPACE, ' ').trim()
