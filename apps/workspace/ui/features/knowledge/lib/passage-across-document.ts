import { locatePassage, type MeasureText, type TextChunk } from './passage-highlight'

export function passageScanOrder(page: number | null | undefined, numPages: number, searched: readonly number[]): number[] {
  const origin = page && page >= 1 && page <= numPages ? page : 1
  const order: number[] = []
  for (let distance = 0; order.length + searched.length < numPages && distance < numPages; distance += 1) {
    for (const number of distance === 0 ? [origin] : [origin + distance, origin - distance]) {
      if (number >= 1 && number <= numPages && !searched.includes(number)) order.push(number)
    }
  }
  return order
}

export async function findPassagePage(
  order: readonly number[],
  readChunks: (page: number) => Promise<TextChunk[]>,
  passage: string,
  isCancelled: () => boolean = () => false,
  measure?: MeasureText,
): Promise<number | null> {
  for (const number of order) {
    if (isCancelled()) return null
    const chunks = await readChunks(number).catch(() => null)
    if (chunks && locatePassage(chunks, passage, measure)) return number
  }
  return null
}
