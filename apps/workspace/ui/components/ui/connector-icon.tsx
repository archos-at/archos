'use client'

import { useState, type JSX } from 'react'
import { cn } from '@/lib/utils'

const TILES = {
  16: { tile: 'size-4 rounded-[3px] text-[10px]', picture: 'p-px' },
  20: { tile: 'size-5 rounded-[4px] text-[11px]', picture: 'p-0.5' },
  24: { tile: 'size-6 rounded-[4px] text-xs', picture: 'p-0.5' },
  32: { tile: 'size-8 rounded-control text-sm', picture: 'p-1' },
  40: { tile: 'size-10 rounded-control text-base', picture: 'p-1.5' },
} as const

export type ConnectorIconSize = keyof typeof TILES

export interface ConnectorIconProps {
  name: string
  src: string | null | undefined
  size?: ConnectorIconSize
  className?: string
}

/** A service's own picture, on white in both themes because services draw theirs for it; its first letter until it loads and where there is none. */
export function ConnectorIcon({ name, src, size = 32, className }: ConnectorIconProps): JSX.Element {
  const [answer, setAnswer] = useState<{ src: string; loaded: boolean } | null>(null)
  const { tile, picture } = TILES[size]
  const known = src && answer?.src === src ? answer : null
  const loaded = known?.loaded === true
  const loading = Boolean(src) && !known
  return (
    <span
      aria-hidden
      data-slot="connector-icon"
      className={cn(
        'bg-sheet text-foreground relative inline-flex shrink-0 items-center justify-center overflow-hidden font-medium leading-none shadow-sm',
        tile,
        className,
      )}
    >
      {!loaded && (
        <span className={cn(loading && 'animate-in fade-in-0 fill-mode-backwards delay-300 motion-reduce:animate-none')}>
          {[...name.trim()][0]?.toLocaleUpperCase()}
        </span>
      )}
      {src && (loading || loaded) && (
        // oxlint-disable-next-line nextjs/no-img-element -- services draw theirs as SVG or ICO too, which the optimizer refuses
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setAnswer({ src, loaded: true })}
          onError={() => setAnswer({ src, loaded: false })}
          className={cn('absolute inset-0 size-full bg-white object-contain', picture, loading && 'opacity-0')}
        />
      )}
    </span>
  )
}
