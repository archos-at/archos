import type { PageSaved } from '@/lib/pages/page-wire'
import { PageRequestError, changedPageIn } from './page-client'

export interface PageBase {
  readonly markdown: string
  readonly contentHash: string
}

export type SavingState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'refused'

export interface PageSaverParts {
  readonly read: () => string
  readonly mergeIn: (base: string, theirs: string) => void
  readonly save: (markdown: string, ifMatch: string, options: { leaving: boolean }) => Promise<PageSaved>
  readonly load: () => Promise<PageBase>
  readonly onState: (state: SavingState) => void
  readonly onSaved: (saved: PageSaved) => void
}

export const SAVE_AFTER_MS = 900
export const SAVE_AT_LATEST_MS = 5_000
const RETRY_AFTER_MS = [2_000, 5_000, 15_000, 30_000] as const

const isRefusal = (error: unknown): boolean => error instanceof PageRequestError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429

export class PageSaver {
  private timer: ReturnType<typeof setTimeout> | null = null
  private waitingSince: number | null = null
  private running: Promise<void> | null = null
  private failures = 0
  private stopped = false

  constructor(
    private base: PageBase,
    private readonly parts: PageSaverParts
  ) {}

  get contentHash(): string {
    return this.base.contentHash
  }

  changed(): void {
    if (this.stopped) return
    const now = Date.now()
    this.waitingSince ??= now
    this.failures = 0
    this.parts.onState('unsaved')
    this.after(Math.min(SAVE_AFTER_MS, Math.max(0, this.waitingSince + SAVE_AT_LATEST_MS - now)))
  }

  async flush({ leaving = false } = {}): Promise<void> {
    this.cancel()
    await this.running
    if (this.stopped) return
    this.running = this.run(leaving).finally(() => {
      this.running = null
    })
    await this.running
  }

  async othersWrote(contentHash: string): Promise<void> {
    if (this.stopped || contentHash === this.base.contentHash) return
    await this.running
    if (this.stopped || contentHash === this.base.contentHash) return
    this.take(await this.parts.load())
  }

  take(theirs: PageBase): void {
    if (theirs.contentHash === this.base.contentHash) return
    this.parts.mergeIn(this.base.markdown, theirs.markdown)
    this.base = theirs
    if (this.parts.read() === theirs.markdown) {
      this.cancel()
      this.parts.onState('saved')
    } else this.changed()
  }

  async stop(): Promise<void> {
    const left = this.flush({ leaving: true })
    await left
    this.stopped = true
    this.cancel()
  }

  private after(wait: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), wait)
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private async run(leaving: boolean): Promise<void> {
    this.waitingSince = null
    const markdown = this.parts.read()
    if (markdown === this.base.markdown) {
      this.parts.onState('saved')
      return
    }
    this.parts.onState('saving')
    try {
      const saved = await this.parts.save(markdown, this.base.contentHash, { leaving })
      this.base = { markdown, contentHash: saved.contentHash }
      this.failures = 0
      this.parts.onSaved(saved)
      if (this.parts.read() === markdown) this.parts.onState('saved')
      else this.changed()
    } catch (error) {
      const theirs = changedPageIn(error)
      if (theirs) {
        this.take(theirs)
        if (leaving) await this.run(false)
        return
      }
      if (isRefusal(error)) {
        this.parts.onState('refused')
        return
      }
      this.parts.onState('offline')
      const wait = RETRY_AFTER_MS[Math.min(this.failures, RETRY_AFTER_MS.length - 1)] as number
      this.failures += 1
      if (!this.stopped) this.after(wait)
    }
  }
}
