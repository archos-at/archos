import copy from '../i18n/pages/comparison'
import { localePath, type Locale } from '../i18n/paths'
import { withName } from './identity'
import { COMPARED_ON, coverOf, evidenceOf, isOwn, OFFICE_TASKS, programName, PROGRAMS, type Cover, type OfficeProgram, type OfficeTask } from './office-programs'

export interface Answer {
  program: OfficeProgram
  task: OfficeTask
  cover: Cover
  word: string
  source?: string
}

export const twinPath = (locale: Locale, extension: 'md' | 'csv'): string => localePath('comparison', locale).replace(/\/$/, `.${extension}`)

export function answersOf(program: OfficeProgram, locale: Locale): Answer[] {
  const { drawing, table } = copy[locale]
  const none = isOwn(program) ? table.no : table.unstated
  return OFFICE_TASKS.map((task) => {
    const cover = coverOf(program, task)
    const claimed = cover === 'whole' || cover === 'partly'
    return { program, task, cover, word: cover === 'none' ? none : drawing[cover], source: claimed ? evidenceOf(program, task, locale).href : undefined }
  })
}

const field = (value: string): string => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

export function comparisonCsv(locale: Locale, site: URL): string {
  const { table, tasks } = copy[locale]
  const rows = PROGRAMS.flatMap((program) =>
    answersOf(program, locale).map(({ task, word, source }) => [programName(program), tasks.names[task], word, source ? new URL(source, site).href : '', COMPARED_ON]),
  )
  return [table.columns, ...rows].map((row) => row.map(field).join(',')).join('\n') + '\n'
}

const row = (cells: string[]): string => `| ${cells.join(' | ')} |`

export function comparisonMarkdown(locale: Locale, site: URL): string {
  const c = withName(copy[locale])
  const absolute = (href: string) => new URL(href, site).href
  const cell = ({ word, source }: Answer) => (source ? `[${word}](${absolute(source)})` : word)
  return (
    [
      `# ${c.title}`,
      c.hero.text,
      `${c.drawing.note}. ${absolute(localePath('comparison', locale))}`,
      `## ${c.table.open}`,
      [
        row([c.table.columns[0], ...OFFICE_TASKS.map((task) => c.tasks.names[task])]),
        row(['---', ...OFFICE_TASKS.map(() => '---')]),
        ...PROGRAMS.map((program) => row([programName(program), ...answersOf(program, locale).map(cell)])),
      ].join('\n'),
      `## ${c.tasks.title}`,
      ...OFFICE_TASKS.map((task) => `### ${c.tasks.names[task]}\n\n${c.tasks.advice[task]}`),
      `## ${c.data.title.replaceAll('\n', ' ')}`,
      `- **${c.data.own.key}**: ${c.data.own.text}\n` +
        c.data.items.map(({ key, text, sources }) => `- **${key}**: ${text} ${sources.map((source) => `[${source.text}](${source.href})`).join(', ')}`).join('\n'),
      `## ${c.method.title}`,
      c.method.items.map(({ key, text }) => `- **${key}**: ${text}`).join('\n'),
      `## ${c.faqTitle}`,
      ...c.faq.map(({ q, a }) => `**${q}**\n${a}`),
    ].join('\n\n') + '\n'
  )
}
