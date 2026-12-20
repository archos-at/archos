export interface FramePaceSummary {
  frames: number
  p50Ms: number
  p95Ms: number
  slowShare: number
}

const RUN_GAP_MS = 250
const SLOW_FRAME_MS = 50

function percentile(sorted: readonly number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0
}

/** How smoothly the model moves under the hand: the time between frames drawn while someone drags, once per viewer. */
export class FramePace {
  private last: number | null = null
  private readonly gaps: number[] = []
  private done = false

  constructor(private readonly wanted = 120) {}

  note(now: number, interacting: boolean): FramePaceSummary | null {
    if (this.done) return null
    const last = this.last
    this.last = interacting ? now : null
    if (!interacting || last === null || now - last > RUN_GAP_MS) return null
    this.gaps.push(now - last)
    if (this.gaps.length < this.wanted) return null
    this.done = true
    const sorted = [...this.gaps].sort((a, b) => a - b)
    return {
      frames: sorted.length,
      p50Ms: Math.round(percentile(sorted, 0.5)),
      p95Ms: Math.round(percentile(sorted, 0.95)),
      slowShare: Math.round((sorted.filter((gap) => gap > SLOW_FRAME_MS).length / sorted.length) * 100) / 100,
    }
  }
}
