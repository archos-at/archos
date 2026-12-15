'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { MOD } from '@/components/shell/shortcuts'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export type HelpPicture = 'line' | 'area' | 'rectangle' | 'pin' | 'frame'

export interface HelpGesture {
  id: string
  picture: HelpPicture
  name: string
  does: string
}

export interface HelpKey {
  key: string
  does: string
}

const DOT = { r: 2.6, fill: 'var(--popover)', stroke: 'currentColor', strokeWidth: 1.4 }
const CURSOR = 'l0 8.5 l2.4 -2.2 l2.2 4.2 l1.6 -0.8 l-2.1 -4.1 l3.2 -0.3 z'

const dots = (points: ReadonlyArray<readonly [number, number]>) =>
  points.map(([cx, cy]) => <circle key={`${cx},${cy}`} cx={cx} cy={cy} {...DOT} />)

const PICTURES: Record<HelpPicture, JSX.Element> = {
  line: (
    <>
      <polyline points="6,24 20,8 34,20 43,9" />
      {dots([
        [6, 24],
        [20, 8],
        [34, 20],
        [43, 9],
      ])}
    </>
  ),
  area: (
    <>
      <polygon points="8,24 18,6 40,10 36,26" fill="currentColor" fillOpacity={0.1} />
      {dots([
        [18, 6],
        [40, 10],
        [36, 26],
      ])}
      <circle cx={8} cy={24} r={4.2} fill="currentColor" stroke="none" />
    </>
  ),
  rectangle: (
    <>
      <rect
        x={7}
        y={7}
        width={30}
        height={18}
        fill="currentColor"
        fillOpacity={0.1}
        strokeDasharray="3 2.5"
      />
      <circle cx={7} cy={7} {...DOT} />
      <path d={`M36 23 ${CURSOR}`} fill="currentColor" stroke="var(--popover)" strokeWidth={0.8} />
    </>
  ),
  pin: (
    <>
      <path
        d="M8 4 h30 a3 3 0 0 1 3 3 v11 a3 3 0 0 1 -3 3 h-17 l-5 5 v-5 h-8 a3 3 0 0 1 -3 -3 v-11 a3 3 0 0 1 3 -3 z"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <path d="M12 10 h22 M12 15 h14" strokeOpacity={0.5} />
      <circle cx={16} cy={29} r={2.4} fill="currentColor" stroke="none" />
    </>
  ),
  frame: (
    <>
      <path d="M13 13 h8 M13 17.5 h14 M13 22 h10" strokeOpacity={0.5} />
      <rect x={7} y={6} width={30} height={21} rx={2} strokeDasharray="3 2.5" />
      <circle cx={7} cy={6} {...DOT} />
      <path d={`M36 25 ${CURSOR}`} fill="currentColor" stroke="var(--popover)" strokeWidth={0.8} />
    </>
  ),
}

function Picture({ picture }: { picture: HelpPicture }): JSX.Element {
  return (
    <svg
      viewBox="0 0 48 34"
      className="text-foreground h-8 w-12 shrink-0"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PICTURES[picture]}
    </svg>
  )
}

export type HelpPlace = 'bar' | 'rail'

const BADGE = 'relative size-5 rounded-full text-[11px] font-semibold after:absolute after:-inset-2.5 pointer-coarse:size-7'

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** A tool's "?": in a bar a glyph beside its word, beside the rail a small disc; each gesture as a picture with a line, the keys below; "?" opens it too. */
export function ToolHelp({
  id,
  title,
  gestures,
  note,
  keys = [],
  touch,
  place = 'bar',
}: {
  id: string
  title: string
  gestures: ReadonlyArray<HelpGesture>
  note?: ReactNode
  keys?: ReadonlyArray<HelpKey>
  touch: boolean
  place?: HelpPlace
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const mod = useModifierLabel()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.defaultPrevented || typing(event.target)) return
      event.preventDefault()
      setOpen((was) => !was)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])
  const trigger = {
    'aria-label': title,
    'aria-keyshortcuts': '?',
    title: touch ? undefined : `${title} (?)`,
    'data-testid': `${id}-help`,
    'data-attr': `${id}-help`,
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {place === 'rail' ? (
          <Button variant="secondary" size="icon" className={BADGE} {...trigger}>
            <span aria-hidden>?</span>
          </Button>
        ) : (
          <ToolbarIconButton {...trigger}>
            <CircleHelp aria-hidden />
          </ToolbarIconButton>
        )}
      </PopoverTrigger>
      <PopoverContent
        side={place === 'rail' ? 'left' : 'top'}
        sideOffset={10}
        className="flex w-80 flex-col gap-3"
        data-testid={`${id}-help-card`}
      >
        <h2 className="text-name">{title}</h2>
        <ul className="flex flex-col gap-3">
          {gestures.map((gesture) => (
            <li
              key={gesture.id}
              className="flex items-center gap-3"
              data-testid={`${id}-help-${gesture.id}`}
            >
              <Picture picture={gesture.picture} />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{gesture.name}</span>
                <span className="text-meta text-muted-foreground text-pretty">{gesture.does}</span>
              </span>
            </li>
          ))}
        </ul>
        {note && (
          <p
            className="text-meta text-muted-foreground text-pretty"
            data-testid={`${id}-help-note`}
          >
            {note}
          </p>
        )}
        {!touch && keys.length > 0 && (
          <dl className="text-meta text-muted-foreground grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 border-t pt-3">
            {keys.map(({ key, does }) => (
              <div key={key} className="contents">
                <dt className="justify-self-start">
                  <Kbd className={cn(key !== MOD && [...key].length === 1 && 'text-sm')}>
                    {key === MOD ? mod : key}
                  </Kbd>
                </dt>
                <dd className="m-0">{does}</dd>
              </div>
            ))}
          </dl>
        )}
      </PopoverContent>
    </Popover>
  )
}
