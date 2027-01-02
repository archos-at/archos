import { useEffect, useEffectEvent, useLayoutEffect, type RefObject } from 'react'
import { useIsPresent } from 'motion/react'
import { asWebAnimation, motionDeliberateMove, motionMove } from '@/components/motion'

const lineOf = (runId: string): HTMLElement | null => document.querySelector(`[data-subagent-row="${CSS.escape(runId)}"]`)

const partsOf = (line: HTMLElement): HTMLElement[] => [...line.querySelectorAll<HTMLElement>('[data-subagent-mark], [data-subagent-name]')]

const inView = (box: DOMRect): boolean => box.bottom > 0 && box.top < window.innerHeight

/** Where the title has to stand to lie on its line in the chat, or null where that line cannot be seen. */
function onLine(title: HTMLElement, line: HTMLElement): string | null {
  const [mark, name] = partsOf(line)
  if (!mark || !name) return null
  const [from, to] = [mark.getBoundingClientRect(), title.getBoundingClientRect()]
  const scale = parseFloat(getComputedStyle(name).fontSize) / parseFloat(getComputedStyle(title).fontSize)
  if (!inView(from) || !Number.isFinite(scale) || typeof title.animate !== 'function') return null
  const middle = (box: DOMRect): number => box.top + box.height / 2
  return `translate(${from.left - to.left}px, ${middle(from) - middle(to)}px) scale(${scale})`
}

const showLine = (line: HTMLElement, shown: boolean): void => {
  for (const part of partsOf(line)) part.style.visibility = shown ? '' : 'hidden'
}

/** The name goes from its line in the chat up to the title, and back to the line on leaving. */
export function useTitleTravel({ title, runId, enters, still }: { title: RefObject<HTMLElement | null>; runId: string; enters: boolean; still: boolean }): void {
  const present = useIsPresent()
  const travel = useEffectEvent((back: boolean): (() => void) | undefined => {
    const [element, line] = [title.current, lineOf(runId)]
    if (!element || !line || still || (!back && !enters)) return
    const away = onLine(element, line)
    if (!away) return
    showLine(line, false)
    const frames = back ? [{ transform: 'none' }, { transform: away }] : [{ transform: away }, { transform: 'none' }]
    const moves = element.animate(frames, { ...asWebAnimation(back ? motionMove : motionDeliberateMove), fill: back ? 'forwards' : 'none' })
    const arrive = (): void => showLine(line, true)
    moves.onfinish = arrive
    return () => {
      arrive()
      moves.cancel()
    }
  })
  useLayoutEffect(() => travel(false), [])
  useEffect(() => (present ? undefined : travel(true)), [present])
}
