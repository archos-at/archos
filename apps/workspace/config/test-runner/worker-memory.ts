declare const Bun: { gc(force: boolean): void }

export const COLLECT_ABOVE_BYTES = 2 ** 30

export function collectEarlierFiles(residentBytes: number, collect: () => void): void {
  if (residentBytes > COLLECT_ABOVE_BYTES) collect()
}

collectEarlierFiles(process.memoryUsage.rss(), () => Bun.gc(true))
