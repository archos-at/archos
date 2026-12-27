export type PlanTone = 'changes' | 'unlike' | 'stays' | 'conflict' | 'done' | 'removed' | 'added' | 'quiet' | 'plain'

export const INK: Record<PlanTone, string> = {
  changes: 'text-info',
  unlike: 'text-info',
  stays: 'text-muted-foreground',
  conflict: 'text-warning',
  done: 'text-success',
  removed: 'text-(--data-series-4)',
  added: 'text-(--data-series-8)',
  quiet: 'text-muted-foreground',
  plain: 'text-foreground',
}

/** Drawn as an outline: elements that stay, differ, or get a surface whose colour is not known. */
export const isHollow = (tone: PlanTone | null): tone is 'stays' | 'unlike' | 'plain' =>
  tone === 'stays' || tone === 'unlike' || tone === 'plain'

export const FADE = 'duration-quick transition-[color] ease-out motion-reduce:transition-none'
