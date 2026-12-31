export const LATE_START_HEADER = 'LATE_START v1'
const LATE_AFTER_MS = 15 * 60_000

/** Said only to a run that starts well after its time: „heute“ and „diese Woche“ mean something else by then. */
export function lateStartBlock(dueAt: Date | undefined, now: Date = new Date()): string {
  if (!dueAt || now.getTime() - dueAt.getTime() < LATE_AFTER_MS) return ''
  return [
    `### ${LATE_START_HEADER}`,
    `Dieser Lauf war für ${dueAt.toISOString()} geplant und startet erst jetzt, um ${now.toISOString()}.`,
    'Termine dazwischen sind ausgefallen und werden nicht einzeln nachgeholt. Hängt der Auftrag von einem Tag oder',
    'Zeitraum ab, berücksichtige beides und sag im Ergebnis, für welchen Zeitraum es gilt.',
  ].join('\n')
}
