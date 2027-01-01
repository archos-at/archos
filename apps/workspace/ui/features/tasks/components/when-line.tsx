'use client'

import { useRef, type JSX } from 'react'
import { useHeightGlide } from '@/components/motion/height-glide'
import { TextSwap } from '@/components/motion/text-swap'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { useWhenLine } from './use-when-line'

/** One line or two, depending on what it says: what stands below it glides to its new place. */
export function WhenLine({ task, lastRun, className, testId }: { task: TaskView; lastRun: TaskRunView | null; className?: string; testId?: string }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const when = useWhenLine(task, lastRun)
  useHeightGlide(ref, when)
  return (
    <span ref={ref} className={className} data-testid={testId}>
      <TextSwap>{when}</TextSwap>
    </span>
  )
}
