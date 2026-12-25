'use client'

import { useEffect, useRef, type FC, type ReactNode } from 'react'
import { ListPlus } from 'lucide-react'
import { Chip } from '@/components/ui/chip'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PlaceDot } from '@/components/ui/place-dot'
import { PRESSABLE_SMALL } from '@/components/ui/press'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'
import { ENERGY_CLASSES } from '@/lib/text/answer-directives'
import { useAnswerData } from './answer-block-context'
import { scrollTravel } from '@/components/motion/reduced-motion'

export const MarkChip: FC<{ tone?: 'success' | 'muted'; children: ReactNode }> = ({ tone = 'success', children }) => (
  <span
    data-testid="answer-mark"
    className={cn(
      'card-meta ml-1.5 inline-flex h-5 items-center rounded-full px-2 align-[1px]',
      tone === 'success' ? 'bg-success-subtle text-success' : 'bg-muted text-muted-foreground'
    )}
  >
    {children}
  </span>
)

export const EnergyClassChip: FC<{ rating: string }> = ({ rating }) => {
  const t = useTranslations(commonCopy)
  const band = (ENERGY_CLASSES as readonly string[]).indexOf(rating) + 1
  if (band <= 0) return <>{rating}</>
  return (
    <abbr
      title={t('markdown.energyClass', { rating })}
      data-testid="energy-class"
      data-class={rating}
      className="mx-0.5 inline-flex h-5 min-w-7 items-center justify-center rounded-full px-1.5 align-[1px] text-[12px] font-semibold no-underline"
      style={{
        backgroundColor: `var(--energy-band-${band})`,
        color: band === ENERGY_CLASSES.length ? 'var(--energy-band-paper)' : 'var(--energy-band-ink)',
      }}
    >
      {rating}
    </abbr>
  )
}

const LETTER_CHIP = 'mx-0.5 inline-flex shrink-0 rounded-full align-[1px] no-underline'

export const PlaceLetterMark: FC<{ letter: string; className?: string }> = ({ letter, className }) => {
  const t = useTranslations(commonCopy)
  return (
    <abbr
      title={t('markdown.placeLetter', { letter })}
      data-testid="answer-place"
      data-letter={letter}
      className={cn(LETTER_CHIP, className)}
    >
      <span className="sr-only">{letter}</span>
      <PlaceDot mark={letter} className="select-none" />
    </abbr>
  )
}

export const PlaceLetterChip: FC<{ letter: string }> = ({ letter }) => {
  const t = useTranslations(commonCopy)
  const { places } = useAnswerData()
  const lit = places?.lit?.letter === letter ? places.lit : null
  const chip = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!lit) return
    chip.current?.scrollIntoView({ block: 'nearest', behavior: scrollTravel() })
  }, [lit])
  if (places && !places.has(letter)) return <>{letter}</>
  const open = places?.open
  if (!open) return <PlaceLetterMark letter={letter} />
  const { hover, shown } = places
  return (
    <button
      ref={chip}
      type="button"
      title={t('markdown.placeLetterOpen', { letter })}
      aria-label={t('markdown.placeLetterOpen', { letter })}
      aria-pressed={Boolean(lit)}
      data-testid="answer-place"
      data-letter={letter}
      data-attr="answer-place-letter"
      onPointerEnter={(event) => event.pointerType === 'mouse' && hover?.(letter, true)}
      onPointerLeave={() => hover?.(letter, false)}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && hover?.(letter, true)}
      onBlur={() => hover?.(letter, false)}
      onClick={(event) => {
        event.stopPropagation()
        open(letter, event.currentTarget)
      }}
      className={cn(LETTER_CHIP, 'cursor-pointer', PRESSABLE_SMALL, FOCUS_RING)}
    >
      <PlaceDot
        mark={letter}
        active={shown === letter}
        className={cn(
          'pointer-coarse:size-[1.625rem] transition-colors duration-snap ease-out motion-reduce:transition-none',
          shown === letter && 'bg-background text-foreground ring-foreground outline-transparent ring-[1.5px] ring-inset'
        )}
      />
    </button>
  )
}

export const cellChipClass = '-my-0.5 align-[1px]'

export const PrefillButton: FC<{ label: string; title: string; onClick: () => void; ariaLabel?: string }> = ({
  label,
  title,
  onClick,
  ariaLabel,
}) => (
  <button
    type="button"
    data-testid="prefill-button"
    title={title}
    aria-label={ariaLabel}
    onClick={onClick}
    className={cn(
      'inline-flex h-6 shrink-0 items-center gap-1 rounded-control bg-card px-2 text-[11px] font-medium text-muted-foreground shadow-xs',
      'transition-colors duration-quick ease-out motion-reduce:transition-none hover:bg-accent hover:text-foreground',
      'focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:h-11 pointer-coarse:px-3 print:hidden'
    )}
  >
    <ListPlus aria-hidden="true" className="size-3 shrink-0" />
    <span className="whitespace-nowrap">{label}</span>
  </button>
)

export const RoleChip: FC<{ children: ReactNode }> = ({ children }) => (
  <Chip size="sm" variant="secondary" className={cellChipClass}>
    {children}
  </Chip>
)
