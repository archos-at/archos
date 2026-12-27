'use client'

import { useEffect, useRef, type FC, type ReactNode, type Ref } from 'react'
import { ChevronRight, ListPlus } from 'lucide-react'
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

const PLACE_CAPSULE =
  '-my-1 inline-flex min-h-6 pointer-coarse:min-h-7 pointer-coarse:leading-[1.625rem] max-w-full cursor-pointer items-baseline border pl-[3px] text-left align-baseline leading-[1.375rem] font-medium ' +
  'transition-colors duration-snap ease-out motion-reduce:transition-none'

/** A lettered place in the sentence: the words that name it and its dot, pressed as one. While its place is held on the plan it is dark, as the pill there is. */
export const PlaceLetterChip: FC<{ letter: string; name?: string }> = ({ letter, name }) => {
  const t = useTranslations(commonCopy)
  const { places } = useAnswerData()
  const lit = places?.lit?.letter === letter ? places.lit : null
  const chip = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!lit) return
    chip.current?.scrollIntoView({ block: 'nearest', behavior: scrollTravel() })
  }, [lit])
  const words = name ? `${name} ` : null
  if (places && !places.has(letter)) return <>{words}{letter}</>
  const open = places?.open
  if (!open) return <>{words}<PlaceLetterMark letter={letter} /></>
  const { close, held, hover, shown } = places
  const onPlan = held === letter
  const lookedAt = shown === letter && !onPlan
  const opens = t('markdown.placeLetterOpen', { letter })
  return (
    <PlaceCapsule
      ref={chip}
      mark={letter}
      name={name}
      label={name ? `${name}: ${opens}` : opens}
      title={opens}
      onPlan={onPlan}
      lookedAt={lookedAt}
      pressed={onPlan || Boolean(lit)}
      onHover={(over) => hover?.(letter, over)}
      onPress={(opener) => (close && onPlan ? close() : open(letter, opener))}
      onLeave={close && held ? close : undefined}
      data-testid="answer-place"
      data-letter={letter}
      data-shown={shown === letter || undefined}
      data-attr="answer-place-letter"
    />
  )
}

interface PlaceCapsuleProps {
  ref?: Ref<HTMLButtonElement>
  mark: string | number
  name?: string
  label: string
  title?: string
  onPlan: boolean
  lookedAt: boolean
  pressed: boolean
  onHover: (over: boolean) => void
  onPress: (opener: HTMLElement) => void
  /** Escape lets go of the held place. */
  onLeave?: () => void
  className?: string
  [data: `data-${string}`]: string | boolean | undefined
}

export const PlaceCapsule: FC<PlaceCapsuleProps> = ({ ref, mark, name, label, title, onPlan, lookedAt, pressed, onHover, onPress, onLeave, className, ...data }) => (
  // eslint-disable-next-line grid/click-label -- `data` carries the name
  <button
    ref={ref}
    type="button"
    title={title}
    aria-label={label}
    aria-pressed={pressed}
    onPointerEnter={(event) => event.pointerType === 'mouse' && onHover(true)}
    onPointerLeave={() => onHover(false)}
    onFocus={(event) => event.currentTarget.matches(':focus-visible') && onHover(true)}
    onBlur={() => onHover(false)}
    onClick={(event) => {
      event.stopPropagation()
      onPress(event.currentTarget)
    }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || !onLeave) return
      event.preventDefault()
      event.stopPropagation()
      onLeave()
    }}
    className={cn(
      PLACE_CAPSULE,
      name ? 'gap-[5px] pr-2' : 'gap-0 pr-0.5 pointer-coarse:pr-2',
      onPlan
        ? 'border-foreground bg-foreground text-background'
        : lookedAt
          ? 'border-foreground/60 bg-foreground/12 text-foreground active:bg-foreground/20'
          : 'border-foreground/25 bg-foreground/6 text-foreground active:bg-foreground/15',
      PRESSABLE_SMALL,
      FOCUS_RING,
      'rounded-[14px] [corner-shape:round] focus-visible:ring-offset-1',
      className
    )}
    {...data}
  >
    <PlaceDot
      mark={mark}
      className={cn(
        'h-[18px] min-w-[18px] w-auto text-[10.5px] transition-colors duration-snap ease-out motion-reduce:transition-none',
        String(mark).length > 1 && 'px-[5px]',
        name ? 'mt-0.5 self-start pointer-coarse:mt-1' : 'self-center',
        onPlan && 'bg-background text-foreground'
      )}
    />
    {name ? <span>{name}</span> : <ChevronRight aria-hidden className="size-3.5 self-center opacity-60" strokeWidth={2.5} />}
  </button>
)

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
