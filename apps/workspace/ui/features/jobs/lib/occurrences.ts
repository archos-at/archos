type CronModule = typeof import('cron-parser')

let parserPromise: Promise<CronModule> | null = null

function loadCronParser(): Promise<CronModule> {
  parserPromise ??= import('cron-parser')
  return parserPromise
}

export async function nextOccurrences(
  cron: string,
  timezone: string,
  count: number,
  after: Date = new Date(),
): Promise<Date[]> {
  const { CronExpressionParser } = await loadCronParser()
  let interval: ReturnType<typeof CronExpressionParser.parse>
  try {
    interval = CronExpressionParser.parse(cron, { tz: timezone, currentDate: after })
  } catch {
    return []
  }
  const out: Date[] = []
  for (let taken = 0; taken < count; taken += 1) {
    const next = nextOrNull(interval)
    if (!next) break
    out.push(next)
  }
  return out
}

function nextOrNull(interval: { next: () => { toDate: () => Date } }): Date | null {
  try {
    return interval.next().toDate()
  } catch {
    return null
  }
}
