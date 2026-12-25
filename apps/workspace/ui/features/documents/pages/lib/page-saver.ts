import type { PageSaved } from '@/lib/pages/page-wire'
import { PageRequestError, changedPageIn, isRefusal } from './page-client'

export interface PageBase {
  readonly markdown: string
  readonly contentHash: string
}

export type SavingState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'refused'

export interface WrittenText {
  readonly read: () => string
  readonly mergeIn: (base: string, theirs: string) => Promise<void> | void
}

export interface UnsentText {
  readonly base: PageBase
  readonly markdown: string
  readonly sent: string | null
}

export interface LoadedPage extends PageBase {
  readonly isOnlyRead?: boolean
  readonly onTaken?: () => void
}

export interface PageSaverParts {
  readonly save: (markdown: string, ifMatch: string, options: { leaving: boolean }) => Promise<PageSaved>
  readonly load: () => Promise<LoadedPage>
  readonly onState?: (state: SavingState) => void
  readonly onSaved?: (saved: PageSaved) => void
  readonly keep?: (unsent: UnsentText | null) => void
}

export const SAVE_AFTER_MS = 900
export const SAVE_AT_LATEST_MS = 5_000
export const KEEP_AFTER_MS = 300
const RETRY_AFTER_MS = [2_000, 5_000, 15_000, 30_000] as const
const MERGES_AT_ONCE = 5

export function textAsLeft(markdown: string): WrittenText {
  let text = markdown
  return {
    read: () => text,
    mergeIn: async (base, theirs) => {
      const { mergedMarkdown } = await import('./page-merge')
      text = mergedMarkdown(base, text, theirs)
    },
  }
}

const wordsOf = (text: string): Set<string> => new Set(text.match(/[\p{L}\p{N}]+/gu) ?? [])

function holdsWhatWasSent(theirs: string, sent: string, base: string): boolean {
  if (theirs === sent) return true
  const [known, there] = [wordsOf(base), wordsOf(theirs)]
  const added = [...wordsOf(sent)].filter((word) => !known.has(word))
  return added.length > 0 && added.every((word) => there.has(word))
}

export const startOf = (theirs: string, base: string, sent: readonly string[]): string => sent.findLast((text) => holdsWhatWasSent(theirs, text, base)) ?? base

export class PageSaver {
  private state: SavingState = 'saved'
  private timer: ReturnType<typeof setTimeout> | null = null
  private keeping: ReturnType<typeof setTimeout> | null = null
  private waitingSince: number | null = null
  private line: Promise<void> = Promise.resolve()
  private failures = 0
  private unanswered: string[]
  private isOver = false

  constructor(
    private base: PageBase,
    private text: WrittenText,
    private readonly parts: PageSaverParts,
    sent: string | null = null
  ) {
    this.unanswered = sent === null ? [] : [sent]
  }

  get unsent(): UnsentText | null {
    const markdown = this.text.read()
    return markdown === this.base.markdown ? null : { base: this.base, markdown, sent: this.unanswered.at(-1) ?? null }
  }

  get written(): string {
    return this.text.read()
  }

  get isWaitingForConnection(): boolean {
    return !this.isOver && (this.state === 'offline' || (this.state !== 'saved' && navigator.onLine === false))
  }

  writtenIn(text: WrittenText, shown: string): void {
    const held = this.text.read()
    this.text = text
    if (held !== shown) void text.mergeIn(shown, held)
    this.compare()
  }

  async left(): Promise<void> {
    this.text = textAsLeft(this.text.read())
    this.keepNow()
    await this.flush({ leaving: true })
  }

  handOver(): void {
    this.isOver = true
    this.cancel()
  }

  compare(): void {
    if (this.unsent) this.changed()
    else this.settled()
  }

  changed(): void {
    if (this.isOver) return
    const now = Date.now()
    this.waitingSince ??= now
    this.show(this.state === 'offline' ? 'offline' : 'unsaved')
    this.keeping ??= setTimeout(() => this.keepNow(), KEEP_AFTER_MS)
    this.after(Math.min(SAVE_AFTER_MS, Math.max(0, this.waitingSince + SAVE_AT_LATEST_MS - now)))
  }

  keepNow(): void {
    if (this.keeping) clearTimeout(this.keeping)
    this.keeping = null
    if (!this.isOver) this.parts.keep?.(this.unsent)
  }

  flush({ leaving = false } = {}): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    return this.isOver ? Promise.resolve() : this.inLine(() => this.send(leaving))
  }

  async tryAgain(): Promise<void> {
    if (this.state === 'offline') await this.flush()
  }

  async othersWrote(contentHash: string): Promise<void> {
    if (contentHash === this.base.contentHash) return
    await this.line
    if (contentHash !== this.base.contentHash) await this.refresh()
  }

  async refresh({ afterRefusal = false } = {}): Promise<void> {
    for (;;) {
      const before = this.base
      const loaded = await this.parts.load()
      let isOutdated = false
      await this.inLine(async () => {
        if (this.isOver) return
        isOutdated = this.base !== before && loaded.contentHash !== this.base.contentHash
        if (isOutdated) return
        loaded.onTaken?.()
        await this.take(loaded)
        if (!this.unsent) this.settled()
        else if (loaded.isOnlyRead || (afterRefusal && loaded.contentHash === before.contentHash)) this.heldBack()
        else this.changed()
      })
      if (!isOutdated) return
    }
  }

  private inLine(work: () => Promise<void>): Promise<void> {
    const done = this.line.then(work)
    this.line = done.catch(() => undefined)
    return done
  }

  private async take(theirs: PageBase): Promise<void> {
    if (theirs.contentHash === this.base.contentHash) return
    const base = startOf(theirs.markdown, this.base.markdown, this.unanswered)
    for (let text: WrittenText | null = null; text !== this.text; ) {
      text = this.text
      const merging = text.mergeIn(base, theirs.markdown)
      if (merging) await merging
    }
    this.unanswered = []
    this.base = { markdown: theirs.markdown, contentHash: theirs.contentHash }
  }

  private async send(leaving: boolean): Promise<void> {
    this.waitingSince = null
    for (let attempt = 0; attempt < MERGES_AT_ONCE; attempt += 1) {
      if (this.isOver) return
      const markdown = this.text.read()
      if (markdown === this.base.markdown) return this.settled()
      this.show('saving')
      try {
        const saving = this.parts.save(markdown, this.base.contentHash, { leaving })
        this.unanswered = [...this.unanswered.filter((sent) => sent !== markdown), markdown]
        this.keepNow()
        const saved = await saving
        this.base = { markdown, contentHash: saved.contentHash }
        this.unanswered = []
        this.failures = 0
        this.parts.onSaved?.(saved)
        if (!this.unsent) return this.settled()
        this.show('unsaved')
        return this.changed()
      } catch (error) {
        const theirs = changedPageIn(error)
        if (!theirs) return this.failed(error)
        const failure = await this.take(theirs).then(
          () => null,
          (reason: unknown) => ({ reason })
        )
        if (failure) return this.failed(failure.reason)
      }
    }
    this.changed()
  }

  private settled(): void {
    this.cancel()
    this.failures = 0
    if (!this.isOver) this.parts.keep?.(null)
    this.show('saved')
  }

  private heldBack(): void {
    this.keepNow()
    this.cancel()
    this.show('refused')
  }

  private failed(error: unknown): void {
    if (isRefusal(error)) return this.show('refused')
    this.show('offline')
    const asked = error instanceof PageRequestError ? (error.retryAfterSeconds ?? 0) * 1_000 : 0
    const wait = RETRY_AFTER_MS[Math.min(this.failures, RETRY_AFTER_MS.length - 1)] as number
    this.failures += 1
    this.after(Math.max(asked, wait))
  }

  private show(state: SavingState): void {
    if (this.state === state) return
    this.state = state
    this.parts.onState?.(state)
  }

  private after(wait: number): void {
    if (this.timer) clearTimeout(this.timer)
    if (!this.isOver) this.timer = setTimeout(() => void this.flush(), wait)
  }

  private cancel(): void {
    for (const timer of [this.timer, this.keeping]) if (timer) clearTimeout(timer)
    this.timer = null
    this.keeping = null
    this.waitingSince = null
  }
}
