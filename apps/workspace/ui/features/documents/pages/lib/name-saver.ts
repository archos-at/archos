export interface NameSaverParts {
  readonly save: (name: string) => Promise<string>
  readonly onNamed: (name: string) => void
  readonly onFailed: () => void
  readonly onState: (isSaved: boolean) => void
}

export const NAME_AFTER_MS = 2_500

export class NameSaver {
  private wanted: string
  private asked: string
  private timer: ReturnType<typeof setTimeout> | null = null
  private sending: { name: string; done: Promise<void> } | null = null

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

  type(name: string): void {
    this.wanted = name.trim() === '' || name === this.given ? this.asked : name
    this.parts.onState(this.isSaved && !this.sending)
    this.rest()
    this.timer = setTimeout(() => void this.flush(), NAME_AFTER_MS)
  }

  async flush({ leaving = false } = {}): Promise<void> {
    this.rest()
    if (leaving && this.sending?.name === this.wanted) return
    if (this.sending && !leaving) await this.sending.done
    if (this.isSaved) return
    const name = this.wanted
    const done = this.parts.save(name).then(
      (given) => {
        this.asked = name
        this.given = given
        this.parts.onNamed(given)
      },
      () => this.parts.onFailed()
    )
    const sending = { name, done }
    this.sending = sending
    await done
    if (this.sending === sending) this.sending = null
    this.parts.onState(this.isSaved)
  }

  private get isSaved(): boolean {
    return this.wanted === this.asked
  }

  private rest(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
