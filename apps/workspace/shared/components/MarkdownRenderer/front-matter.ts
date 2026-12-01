const OPENER = /^﻿?[ \t]*---[ \t]*\r?\n/
const CLOSER = /^[ \t]*(?:---|\.\.\.)[ \t]*$/
const YAML_LINE = /^(?:\s*$|\s*#|\s*[\w"'-][^:]*:(?:\s|$)|\s+\S|\s*-\s)/

export const stripFrontMatter = (content: string, streaming = false): string => {
  const opener = OPENER.exec(content)
  if (!opener) return content
  const lines = content.slice(opener[0].length).split('\n')
  const close = lines.findIndex((line) => CLOSER.test(line))
  const head = close === -1 ? lines.slice(0, -1) : lines.slice(0, close)
  const yaml = head.every((line) => YAML_LINE.test(line))
  if (close === -1) return streaming && yaml ? '' : content
  if (head.length === 0 || !yaml) return content
  return lines
    .slice(close + 1)
    .join('\n')
    .replace(/^\s*\n/, '')
}
