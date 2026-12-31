'use client'

import { useEffect, useRef, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { GlyphSwap } from '@/components/motion/swap'
import { AudioWave } from '@/components/ui/audio-wave'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { chatCopy } from '@/i18n/namespaces/chat'
import { MAX_DICTATION_SECONDS } from '@/lib/dictation/contract'
import { formatDurationElapsed } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useDictation, type DictationErrorKey, type DictationState } from '../hooks/use-dictation'
import { DICTATION_SHORTCUT } from '../lib/shortcut'

export interface DictationButtonProps {
  locale: string
  disabled?: boolean
  onTranscript: (text: string) => void
  onError: (message: string) => void
  onExplain?: (reason: string) => void
  readContext?: () => string
  channel?: DictationChannel
}

export interface DictationSnapshot {
  state: DictationState
  toggle: () => void
  release: (heldMs: number) => void
}

export interface DictationChannel {
  get: () => DictationSnapshot
  publish: (snapshot: DictationSnapshot) => void
  subscribe: (listener: () => void) => () => void
}

export function createDictationChannel(): DictationChannel {
  let snapshot: DictationSnapshot = { state: { phase: 'checking' }, toggle: () => {}, release: () => {} }
  const listeners = new Set<() => void>()
  return {
    get: () => snapshot,
    publish: (next) => {
      snapshot = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function DictationButton({
  locale,
  disabled = false,
  onTranscript,
  onError,
  onExplain,
  readContext,
  channel,
}: DictationButtonProps) {
  const t = useTranslations(chatCopy)
  const { state, toggle, release } = useDictation({
    locale,
    onTranscript,
    onError: (key: DictationErrorKey) => onError(t(`dictation.errors.${key}`)),
    readContext,
  })
  useEffect(() => {
    const idle = () => {}
    channel?.publish(disabled ? { state, toggle: idle, release: idle } : { state, toggle, release })
  }, [channel, disabled, state, toggle, release])
  return (
    <DictationControl
      state={state}
      locale={locale}
      disabled={disabled}
      onToggle={toggle}
      onRelease={release}
      onExplain={onExplain}
    />
  )
}

function usePressAndHold(onPress: () => void, onRelease?: (heldMs: number) => void) {
  const pressedAt = useRef<number | null>(null)
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return
      const startedAt = performance.now()
      pressedAt.current = startedAt
      onPress()
      const finish = () => {
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
        if (pressedAt.current !== startedAt) return
        pressedAt.current = null
        onRelease?.(performance.now() - startedAt)
      }
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
    },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) onPress()
    },
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
  }
}

const HOLDABLE = 'touch-manipulation select-none [-webkit-touch-callout:none]'

export interface DictationControlProps {
  state: DictationState
  locale: string
  disabled?: boolean
  onToggle: () => void
  onRelease?: (heldMs: number) => void
  onExplain?: (reason: string) => void
}

export function DictationControl({
  state,
  locale,
  disabled = false,
  onToggle,
  onRelease,
  onExplain,
}: DictationControlProps) {
  const t = useTranslations(chatCopy)
  const press = usePressAndHold(onToggle, onRelease)
  if (state.phase === 'unavailable' || state.phase === 'checking') {
    const reason = state.phase === 'unavailable' ? t(`dictation.unavailable.${state.reason}`) : t('dictation.start')
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {/* `aria-disabled`, not `disabled`: a disabled button fires no events,
              so a finger pressing it learned nothing. Pressing it now says why. */}
          <Button
            variant="ghost"
            size="icon"
            className="text-subtle size-[34px] cursor-not-allowed rounded-lg opacity-50"
            aria-disabled="true"
            aria-label={`${t('dictation.start')}: ${reason}`}
            onClick={() => {
              if (state.phase === 'unavailable') onExplain?.(reason)
            }}
            data-testid="dictation-unavailable"
            data-attr="dictation-unavailable"
          >
            <Mic className="size-4" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-64">
          {reason}
        </TooltipContent>
      </Tooltip>
    )
  }

  if (state.phase === 'recording') {
    const elapsed = formatDurationElapsed(state.elapsedSeconds, locale)
    return (
      <Button
        variant="ghost"
        size="sm"
        className={cn(
          'text-destructive hover:text-destructive pointer-coarse:size-11 pointer-coarse:px-0 @max-sm:min-w-[34px] @max-sm:px-0 relative h-[34px] gap-1.5 rounded-lg px-2.5 tabular-nums',
          HOLDABLE
        )}
        {...press}
        aria-label={`${t('dictation.stop')} (${t('dictation.recording', { elapsed })})`}
        aria-keyshortcuts="Escape"
        title={t('dictation.stopHint')}
        data-testid="dictation-recording"
        data-attr="dictation-stop"
      >
        <GlyphSwap name="stop" className="pointer-events-none">
          <Square className="size-3 fill-current" aria-hidden="true" />
        </GlyphSwap>
        <AudioWave levels={state.levels} className="pointer-coarse:hidden @max-md:hidden" />
        <span aria-hidden="true" className="pointer-coarse:hidden @max-sm:hidden">
          {elapsed}
        </span>
        <RecordingDot
          className="absolute end-0.5 top-0.5 hidden size-2 @max-sm:flex pointer-coarse:hidden"
          data-testid="dictation-recording-dot"
        />
      </Button>
    )
  }

  const starting = state.phase === 'starting'
  const busy = starting || state.phase === 'transcribing'
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('text-subtle relative size-[34px] rounded-lg', HOLDABLE)}
      {...press}
      disabled={starting ? false : disabled || busy}
      aria-label={
        state.phase === 'transcribing'
          ? t('dictation.transcribing')
          : starting
            ? t('dictation.starting')
            : t('dictation.start')
      }
      aria-busy={busy}
      aria-keyshortcuts={DICTATION_SHORTCUT}
      title={
        state.phase === 'transcribing'
          ? t('dictation.transcribing')
          : starting
            ? t('dictation.starting')
            : t('dictation.startHint', { minutes: MAX_DICTATION_SECONDS / 60 })
      }
      data-testid="dictation-button"
      data-attr="dictation-start"
    >
      <GlyphSwap name={busy ? 'busy' : 'idle'} className="pointer-events-none">
        {busy ? (
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <Mic className="size-4" aria-hidden="true" />
        )}
      </GlyphSwap>
    </Button>
  )
}

function RecordingDot({ className, ...rest }: { className?: string; 'data-testid'?: string }) {
  return (
    <span className={cn('relative flex size-2.5 shrink-0', className)} aria-hidden="true" {...rest}>
      <span className="bg-destructive/50 absolute inset-0 animate-ping rounded-full motion-reduce:animate-none" />
      <span className="bg-destructive relative size-full rounded-full" />
    </span>
  )
}

export interface DictationStripProps {
  state: DictationState
  locale: string
  onToggle: () => void
  className?: string
}

export function DictationStrip({ state, locale, onToggle, className }: DictationStripProps) {
  const tCapture = useTranslations(captureCopy)
  if (state.phase === 'transcribing') {
    return (
      <div
        role="status"
        data-testid="dictation-strip"
        className={cn(
          'bg-muted/70 text-muted-foreground pointer-coarse:flex mt-2 hidden min-h-12 items-center gap-3 rounded-lg px-3.5 text-sm',
          className
        )}
      >
        <Loader2
          className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {tCapture('dictation.transcribing')}
      </div>
    )
  }
  if (state.phase !== 'recording') return null

  const elapsed = formatDurationElapsed(state.elapsedSeconds, locale)
  const limit = formatDurationElapsed(MAX_DICTATION_SECONDS, locale)
  const share = Math.min(1, state.elapsedSeconds / MAX_DICTATION_SECONDS)
  return (
    <button
      type="button"
      onClick={onToggle}
      data-testid="dictation-strip"
      data-attr="dictation-stop"
      aria-label={`${tCapture('dictation.tapToInsert')} (${elapsed})`}
      className={cn(
        'bg-muted/70 focus-visible:ring-ring/50 pointer-coarse:flex relative mt-2 hidden min-h-12 w-full items-center gap-3 overflow-hidden rounded-lg px-3.5 text-left focus-visible:ring-2 active:scale-[0.99] motion-reduce:active:scale-100',
        className
      )}
    >
      <RecordingDot />
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="text-foreground text-sm font-medium">{tCapture('dictation.recording')}</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {tCapture('dictation.elapsedOfLimit', { elapsed, limit })}
        </span>
      </span>
      <AudioWave levels={state.levels} className="text-foreground/70 h-5" />
      <span className="text-foreground shrink-0 text-xs font-medium">
        {tCapture('dictation.tapToInsert')}
      </span>
      {/* How much of the limit is spent: a recording that stops by itself at
          the limit should not surprise anyone who could see it coming. */}
      <span
        aria-hidden="true"
        className="bg-foreground/25 duration-base absolute inset-x-0 bottom-0 h-0.5 origin-left transition-transform ease-out motion-reduce:transition-none"
        style={{ transform: `scaleX(${share.toFixed(3)})` }}
      />
    </button>
  )
}

export function useDictationUnderWay(channel: DictationChannel): boolean {
  const underWay = () => ['recording', 'transcribing'].includes(channel.get().state.phase)
  return useSyncExternalStore(channel.subscribe, underWay, underWay)
}

export function LiveDictationStrip({ channel, locale }: { channel: DictationChannel; locale: string }) {
  const { state, toggle } = useSyncExternalStore(channel.subscribe, channel.get, channel.get)
  const shown = state.phase === 'recording' || state.phase === 'transcribing'
  return <Arrival>{shown && <DictationStrip state={state} locale={locale} onToggle={toggle} />}</Arrival>
}
