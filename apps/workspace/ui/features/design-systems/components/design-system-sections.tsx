'use client'

import { useId, useRef, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown, CircleAlert } from 'lucide-react'
import type { ColorSlot, DesignJson } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LANGUAGE_AXES } from '@/shared/document-design/compiler/language.mjs'
import {
  ASSET_SLOTS,
  COLOR_SLOTS,
  FACE_SLOTS,
  TEMPLATE_SLOTS,
} from '@/shared/document-design/compiler/slots.mjs'
import { cn } from '@/lib/utils'
import { refusalSentence } from '../lib/refusal-sentence'

export type Refusals = ReadonlyMap<string, readonly string[]>

export interface DesignProps {
  design: DesignJson
  editable: boolean
  refusals: Refusals
  onChange: (change: (design: DesignJson) => void) => void
}

/** Every slot a refusal can name, so `anchorOf` places it beside that slot. */
export const SLOT_ANCHORS: readonly string[] = [
  'name',
  ...COLOR_SLOTS.map((slot) => `color.${slot}`),
  'color.series',
  ...FACE_SLOTS.map((slot) => `type.${slot}`),
  'type.print',
  'type.slide',
  'page',
  ...LANGUAGE_AXES.map((axis) => `language.${axis}`),
  ...ASSET_SLOTS.map((slot) => `assets.${slot}`),
  ...Object.keys(TEMPLATE_SLOTS).map((slot) => `templates.${slot}`),
]

export const SETTING_ROW = 'flex min-h-14 flex-col justify-center gap-2 py-2.5'

export const isHex = (value: string): boolean => /^#[0-9a-fA-F]{6}$/.test(value)

export function RefusalNote({
  problems,
}: {
  problems: readonly string[] | undefined
}): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  return problems && problems.length > 0 ? (
  <ul className="flex flex-col gap-1.5" data-testid="design-system-refusal">
    {problems.map((problem) => (
      <li key={problem} className="text-destructive flex items-start gap-1.5 text-sm">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p className="min-w-0">{refusalSentence(t, problem)}</p>
      </li>
    ))}
  </ul>
  ) : null
}

/** A folded group of settings. `open` opens it, for a refusal inside or a press elsewhere; the person closes and opens it at will. */
export function Disclosure({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  open: boolean
  onToggle?: (open: boolean) => void
  children: ReactNode
}): JSX.Element {
  const [shown, setShown] = useState(open)
  const [asked, setAsked] = useState(open)
  if (open !== asked) {
    setAsked(open)
    if (open) setShown(true)
  }
  return (
    <details
      open={shown}
      data-testid={`design-system-more-${id}`}
      onToggle={(event) => {
        if (event.target !== event.currentTarget || event.currentTarget.open === shown) return
        setShown(event.currentTarget.open)
        onToggle?.(event.currentTarget.open)
      }}
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 text-sm font-medium">{title}</span>
        <ChevronDown
          className="text-muted-foreground size-4 shrink-0 transition-transform [details[open]>summary>&]:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="flex flex-col gap-4 pb-5">{children}</div>
    </details>
  )
}

interface ColorRowProps {
  label: string
  slot: ColorSlot
  editable: boolean
  refused: readonly string[] | undefined
  onChange: (value: string) => void
  /** Ready colours to pick with one press, before the person's own. */
  presets?: readonly string[]
}

export function ColorRow({
  label,
  slot,
  editable,
  refused,
  onChange,
  presets,
}: ColorRowProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const current = slot.value.toLowerCase()
  const type = (text: string): void => {
    const value = /^[0-9a-f]{6}$/i.test(text) ? `#${text}` : text
    setTyped(isHex(value) ? null : text)
    if (isHex(value)) onChange(value)
  }
  const commit = (): void => {
    if (typed !== null) onChange(typed)
    setTyped(null)
  }
  return (
    <li className={SETTING_ROW}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor={id} className="text-sm font-medium">
            {label}
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={t('colors.picker', { slot: label })}
            className="shadow-press size-9 shrink-0 cursor-pointer rounded-full disabled:cursor-default [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
            value={isHex(current) ? current : ''}
            disabled={!editable}
            onChange={(event) => onChange(event.target.value)}
          />
          <Input
            id={id}
            aria-label={t('colors.hex', { slot: label })}
            aria-invalid={refused ? true : undefined}
            className="w-24 font-mono text-xs"
            value={typed ?? slot.value}
            readOnly={!editable}
            onChange={(event) => type(event.target.value.trim())}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit()
            }}
          />
        </div>
      </div>
      {presets && editable ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
          {presets.map((color) => (
            <button
              key={color}
              type="button"
              data-attr="appearance-accent-pick"
              aria-label={t('basics.accent.preset', { color })}
              aria-pressed={current === color}
              className={cn(
                'shadow-press flex size-8 items-center justify-center rounded-full transition-transform hover:scale-105 pointer-coarse:size-11',
                current === color && 'ring-ring ring-2 ring-offset-2'
              )}
              style={{ backgroundColor: color }}
              onClick={() => onChange(color)}
            ></button>
          ))}
        </div>
      ) : null}
      <RefusalNote problems={refused} />
    </li>
  )
}

export function NumberField({
  label,
  value,
  editable,
  step,
  onChange,
}: {
  label: string
  value: number
  editable: boolean
  step: number
  onChange: (value: number) => void
}): JSX.Element {
  return (
    <Input
      type="number"
      aria-label={label}
      className="w-20 tabular-nums"
      value={Number.isFinite(value) ? value : ''}
      step={step}
      min={0}
      readOnly={!editable}
      onChange={(event) =>
        onChange(event.target.value === '' ? Number.NaN : Number(event.target.value))
      }
    />
  )
}

export function FileSlotRow({
  slot,
  label,
  hint,
  path,
  accept,
  editable,
  busy,
  refused,
  onUpload,
  onRemove,
}: {
  slot: string
  label: string
  hint?: ReactNode
  path: string | null
  accept: string
  editable: boolean
  busy: boolean
  refused: readonly string[] | undefined
  onUpload: (file: File) => void
  onRemove: () => void
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const input = useRef<HTMLInputElement>(null)
  return (
    <li className={SETTING_ROW} data-testid={`design-system-file-${slot}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{label}</span>
        </div>
        {hint ? <span className="text-muted-foreground text-sm">{hint}</span> : null}
        {editable ? (
          <>
            <Button
              type="button"
              data-attr="appearance-file-upload"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {path ? t('files.replace') : t('files.upload')}
            </Button>
            {path ? (
              <Button
                type="button"
                data-attr="appearance-file-remove"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={onRemove}
              >
                {t('files.remove')}
              </Button>
            ) : null}
            <input
              ref={input}
              type="file"
              accept={accept}
              className="hidden"
              data-testid={`file-input-${slot}`}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) onUpload(file)
              }}
            />
          </>
        ) : null}
      </div>
      <RefusalNote problems={refused} />
    </li>
  )
}
