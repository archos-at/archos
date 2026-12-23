import { isRefusal } from './page-client'

export type NameState = 'saved' | 'unsaved' | 'offline'

export interface NameSaverParts {
  readonly save: (name: string) => Promise<string>
  readonly onNamed: (name: string) => void
  readonly onFailed: () => void
  readonly onState: (state: NameState) => void
  readonly keep?: (unsent: string | null) => void
  readonly readAgain?: () => void
}

export const NAME_AFTER_MS = 2_500
const RETRY_AFTER_MS = [2_000, 5_000, 15_000, 30_000] as const

export class NameSaver {
  private wanted: string
  private asked: string
  private timer: ReturnType<typeof setTimeout> | null = null
  private sending: { name: string; done: Promise<void> } | null = null
  private failures = 0
  private namedAt = 0
  private passedOver: string | null = null
  private isOver = false

  constructor(
    private given: string,
    private readonly parts: NameSaverParts
  ) {
    this.wanted = given
    this.asked = given
  }

  get name(): string {
    return this.isSaved ? this.given : this.wanted
  }

  get unsent(): string | null {
    return this.isSaved ? null : this.wanted
  }

  get isWaitingForConnection(): boolean {
    return !this.isOver && !this.isSaved && (this.failures > 0 || navigator.onLine === false)
  }

  type(name: string): void {
    this.wanted = name.trim() === '' || name === this.given ? this.asked : name
    this.parts.keep?.(this.unsent)
    this.tell()
    this.after(NAME_AFTER_MS)
  }

  /** The page got its name elsewhere. One that is being typed here is not taken away. */
  isNamed(name: string, { readAt = Number.POSITIVE_INFINITY }: { readAt?: number } = {}): void {
    const isTold = readAt === Number.POSITIVE_INFINITY
    if (!isTold && (!this.isSaved || this.sending || readAt < this.namedAt)) {
      this.passedOver = name
      return this.lookAgain()
    }
    this.passedOver = null
    if (name === this.given && this.isSaved) return
    this.sending = null
    this.wanted = name
    this.settle(name, name)
    this.parts.keep?.(null)
    this.tell()
  }

  async flush({ leaving = false } = {}): Promise<void> {
    this.rest()
    if (leaving && this.sending?.name === this.wanted) return
    if (this.sending && !leaving) await this.sending.done
    if (this.isSaved || this.isOver) return this.lookAgain()
    const name = this.wanted
    const sending = { name, done: Promise.resolve() }
    this.sending = sending
    sending.done = this.parts.save(name).then(
      (given) => {
        if (this.sending === sending) this.settle(name, given)
      },
      (error: unknown) => this.failed(error)
    )
    await sending.done
    if (this.sending === sending) this.sending = null
    this.parts.keep?.(this.unsent)
    this.tell()
    this.lookAgain()
  }

  async tryAgain(): Promise<void> {
    if (this.failures > 0) await this.flush()
  }

  /** Somebody else sends this name now. */
  handOver(): void {
    this.isOver = true
    this.rest()
  }

  private get isSaved(): boolean {
    return this.wanted === this.asked
  }

  private lookAgain(): void {
    if (this.passedOver === null || !this.isSaved || this.sending || this.isOver) return
    const isAnother = this.passedOver !== this.given
    this.passedOver = null
    if (isAnother) this.parts.readAgain?.()
  }

  private settle(asked: string, given: string): void {
    this.asked = asked
    this.given = given
    this.failures = 0
    this.namedAt = performance.now()
    this.parts.onNamed(given)
  }

  private failed(error: unknown): void {
    if (isRefusal(error)) {
      this.failures = 0
      return this.parts.onFailed()
    }
    this.after(RETRY_AFTER_MS[Math.min(this.failures, RETRY_AFTER_MS.length - 1)] as number)
    this.failures += 1
  }

  private tell(): void {
    this.parts.onState(this.isSaved && !this.sending ? 'saved' : this.failures > 0 ? 'offline' : 'unsaved')
  }

  private after(wait: number): void {
    this.rest()
    if (!this.isOver) this.timer = setTimeout(() => void this.flush(), wait)
  }

  private rest(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
