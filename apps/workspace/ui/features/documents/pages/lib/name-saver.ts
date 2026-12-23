import { SAVE_AFTER_MS } from './page-saver'

export interface NameSaverParts {
  readonly save: (name: string, options: { leaving: boolean }) => Promise<void>
  readonly onSaved: (name: string) => void
  readonly onFailed: () => void
  readonly onState: (isSaved: boolean) => void
}

export class NameSaver {
  private wanted: string
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null

  constructor(
    private saved: string,
    private readonly parts: NameSaverParts
  ) {
    this.wanted = saved
  }

  type(name: string): void {
    this.wanted = name.trim() === '' ? this.saved : name
    this.parts.onState(this.wanted === this.saved && !this.running)
    this.wait()
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS)
  }

  async flush({ leaving = false } = {}): Promise<void> {
    this.wait()
    if (this.running && !leaving) await this.running
    if (this.wanted === this.saved) return
    const name = this.wanted
    const run = this.parts.save(name, { leaving }).then(
      () => {
        this.saved = name
        this.parts.onSaved(name)
      },
      () => this.parts.onFailed()
    )
    this.running = run
    await run
    if (this.running === run) this.running = null
    this.parts.onState(this.wanted === this.saved)
  }

  private wait(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
