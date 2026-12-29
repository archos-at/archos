import type { ExtractorName } from './extract.ts'

const PLAIN = ['txt', 'text', 'md', 'markdown', 'csv', 'tsv', 'log', 'ini', 'json', 'xml', 'yaml', 'yml', 'onlv', 'gaeb', 'x81', 'x82', 'x83', 'x84', 'x85', 'x86', 'd81', 'd82', 'd83', 'd84', 'd85', 'd86']
const OFFICE = [
  'docx', 'docm', 'dotx', 'dotm', 'doc', 'dot', 'rtf',
  'xlsx', 'xlsm', 'xltx', 'xltm', 'xls', 'xlt',
  'pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'ppt', 'pps',
  'odt', 'ott', 'ods', 'ots', 'odp', 'otp',
]

const KINDS = new Map<string, ExtractorName>([
  ['pdf', 'pdf'],
  ...OFFICE.map((ending) => [ending, 'office'] as const),
  ...PLAIN.map((ending) => [ending, 'plain'] as const),
  ['html', 'web'],
  ['htm', 'web'],
  ['eml', 'mail'],
  ['msg', 'office'],
])

/** Null for a kind that never holds text, such as a photo or a CAD drawing. */
export function kindOf(name: string): ExtractorName | null {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? null : (KINDS.get(name.slice(dot + 1).toLowerCase()) ?? null)
}
