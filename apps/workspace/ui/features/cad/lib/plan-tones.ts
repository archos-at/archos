export type PlanTone = 'changes' | 'unlike' | 'stays' | 'conflict' | 'done' | 'removed' | 'added' | 'quiet'

export const INK: Record<PlanTone, string> = {
  changes: 'text-info',
  unlike: 'text-info',
  stays: 'text-muted-foreground',
  conflict: 'text-warning',
  done: 'text-success',
  removed: 'text-(--data-series-4)',
  added: 'text-(--data-series-8)',
  quiet: 'text-muted-foreground',
}

export const FADE = 'duration-quick transition-[color] ease-out motion-reduce:transition-none'
