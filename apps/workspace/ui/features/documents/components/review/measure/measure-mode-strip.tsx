'use client'

import type { JSX, ReactNode } from 'react'
import { ScanSearch, Undo2, X } from 'lucide-react'
import {
  FloatingToolbar,
  ToolbarDivider,
  ToolbarIconButton,
  ToolbarTextButton,
} from '@/components/ui/floating-toolbar'
import { Kbd } from '@/components/ui/kbd'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { STRIP_MODES, type SheetTape, type StripMode } from '../../../hooks/use-sheet-tape'
import { MeasureHelp } from './measure-help'

export const MODE_KEYS: Record<StripMode, string> = { drawn: 'D', room: 'A' }

export const DETECT_ROOMS_KEY = 'R'

export function MeasureModeStrip({
  unscaled = false,
  tape,
  scale,
  onExit,
  onDetectRooms,
  detecting = false,
  touch = false,
}: {
  unscaled?: boolean
  tape: SheetTape
  scale: ReactNode
  onExit: () => void
  onDetectRooms?: () => void
  detecting?: boolean
  touch?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const undoable = tape.points.length > 0 && tape.phase !== 'measuring'
  return (
    <FloatingToolbar
      className="pointer-events-auto"
      data-testid="measure-mode-strip"
      aria-label={t('review.measure.label')}
    >
      <ToggleGroup
        type="single"
        segmented
        size="sm"
        value={tape.mode}
        aria-label={t('review.measure.modesLabel')}
        onValueChange={(value) => {
          if ((STRIP_MODES as readonly string[]).includes(value)) tape.setMode(value as StripMode)
        }}
      >
        {STRIP_MODES.map((mode) => (
          <Tooltip key={mode}>
            <TooltipTrigger asChild>
              <ToggleGroupItem
                value={mode}
                disabled={unscaled && mode === 'room'}
                aria-keyshortcuts={MODE_KEYS[mode]}
                data-testid={`measure-mode-${mode}`}
                className="h-7 px-2 text-xs pointer-coarse:h-11 max-sm:px-1.5"
              >
                {t(`review.measure.modes.${mode}`)}
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-56">
              <span className="font-medium">{t(`review.measure.modes.${mode}`)}</span>{' '}
              <Kbd className="ml-1">{MODE_KEYS[mode]}</Kbd>
              <span className="block opacity-80">{t(`review.measure.modeHelp.${mode}`)}</span>
            </TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      <Tooltip>
        <TooltipTrigger asChild>
          <ToolbarIconButton
            aria-label={t('review.measure.undoPoint')}
            aria-keyshortcuts="Backspace"
            data-testid="measure-undo-point"
            disabled={!undoable}
            onClick={tape.undo}
          >
            <Undo2 aria-hidden />
          </ToolbarIconButton>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {t('review.measure.undoPoint')} <Kbd className="ml-1">⌫</Kbd>
        </TooltipContent>
      </Tooltip>
      {tape.mode === 'drawn' && (
        <ToolbarTextButton
          disabled={!tape.canFinish}
          aria-keyshortcuts="Enter"
          data-testid="measure-finish"
          className="text-foreground font-medium"
          onClick={tape.finish}
        >
          {t('review.measure.finish')}
        </ToolbarTextButton>
      )}
      {onDetectRooms && (
        <>
          <ToolbarDivider className="max-sm:hidden" />
          <Tooltip>
            <TooltipTrigger asChild>
              <ToolbarTextButton
                aria-keyshortcuts={DETECT_ROOMS_KEY}
                data-testid="measure-detect-rooms"
                className="text-foreground gap-1.5 font-medium max-sm:hidden"
                aria-disabled={detecting || undefined}
                aria-busy={detecting || undefined}
                onClick={() => {
                  if (!detecting) onDetectRooms()
                }}
              >
                <ScanSearch className="size-3.5" aria-hidden />
                {t('review.measure.rooms.detect')}
              </ToolbarTextButton>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-56">
              {t('review.measure.rooms.detectHelp')} <Kbd className="ml-1">{DETECT_ROOMS_KEY}</Kbd>
            </TooltipContent>
          </Tooltip>
        </>
      )}
      <span className={unscaled ? 'contents' : 'contents pointer-coarse:max-sm:hidden'}>
        <ToolbarDivider />
        {scale}
      </span>
      <ToolbarDivider />
      <MeasureHelp touch={touch} onSheet={unscaled || tape.unscaled(tape.page ?? 0)} />
      <Tooltip>
        <TooltipTrigger asChild>
          <ToolbarIconButton aria-label={t('review.measure.exit')} data-testid="measure-exit" onClick={onExit}>
            <X aria-hidden />
          </ToolbarIconButton>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {t('review.measure.exit')} <Kbd className="ml-1">M</Kbd>
        </TooltipContent>
      </Tooltip>
    </FloatingToolbar>
  )
}
