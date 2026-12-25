import { closesCodeFence, openingCodeFence, type CodeFence } from './code-fence'

const INLINE_CODE = /((?<!\\)`+[^`]*`+)/

/** The Markdown with everything outside its code rewritten, a stretch of a line at a time. */
export function outsideCode(markdown: string, rewrite: (words: string) => string): string {
  let fence: CodeFence | null = null
  return markdown
    .split('\n')
    .map((line) => {
      if (fence) {
        if (closesCodeFence(line, fence)) fence = null
        return line
      }
      fence = openingCodeFence(line)
      return fence
        ? line
        : line
            .split(INLINE_CODE)
            .map((words, index) => (index % 2 === 1 ? words : rewrite(words)))
            .join('')
    })
    .join('\n')
}
