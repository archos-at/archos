'use client'

import { useId, type JSX } from 'react'
import type { ColorSlot, DesignJson } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { accentGround } from '@/shared/document-design/compiler/accent-ground.mjs'
import { languageOf } from '@/shared/document-design/compiler/language.mjs'
import { faceFamily } from '../lib/look-drawing'
import { chooseTypeface, letteringOf, letteringsFor } from '../lib/typeface-choice'
import { LanguageRow } from './design-language-rows'
import { ColorRow, FileSlotRow, SETTING_ROW, isHex, type DesignProps } from './design-system-sections'

/** Strong enough to stay readable on white and on a light band. */
export const ACCENT_PRESETS = [
  '#c42b1c',
  '#9a3412',
  '#1d4ed8',
  '#0f766e',
  '#047857',
  '#7c3aed',
  '#be185d',
  '#374151',
] as const

const BASIC_COLOR_SLOTS = ['accent', 'ink', 'text'] as const
const BASIC_AXES = ['logo', 'accent', 'titles', 'align', 'tables'] as const

/** Every slot the first rows show. */
export const BASIC_ANCHORS: readonly string[] = [
  'assets.logo',
  ...BASIC_AXES.map((axis) => `language.${axis}`),
  ...BASIC_COLOR_SLOTS.map((slot) => `color.${slot}`),
]

interface BasicsProps extends DesignProps {
  saved: DesignJson
  logo: string | null
  busy: boolean
  onUploadLogo: (file: File) => void
  onOwnFont: () => void
}

export function DesignSystemBasics({ saved, logo, busy, onUploadLogo, onOwnFont, ...row }: BasicsProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { design, editable, refusals, onChange } = row
  const path = design.assets.logo ?? null
  const color = (slot: string) => design.color[slot] as ColorSlot
  const setAccent = (value: string) =>
    onChange((next) => {
      ;(next.color.accent as ColorSlot).value = value
      const paper = (next.color.paper as ColorSlot).value
      const text = (next.color.text as ColorSlot).value
      if ([value, paper, text].every(isHex))
        (next.color.accentSoft as ColorSlot).value = accentGround({ paper, text, accent: value })
    })
  const inkShows = languageOf(design).accent !== 'titles'
  return (
    <ul className="divide-border divide-y" data-testid="design-system-basics">
      <FileSlotRow
        slot="logo"
        label={t('files.slots.logo')}
        hint={path ? <LogoThumbnail src={logo} paper={color('paper').value} /> : editable ? 'SVG' : t('files.none')}
        path={path}
        accept=".svg"
        editable={editable}
        busy={busy}
        refused={refusals.get('assets.logo')}
        onUpload={onUploadLogo}
        onRemove={() => onChange((next) => void (next.assets.logo = null))}
      />
      {path ? <LanguageRow axis="logo" {...row} /> : null}
      <ColorRow
        label={t('basics.accent.title')}
        slot={color('accent')}
        editable={editable}
        refused={refusals.get('color.accent')}
        onChange={setAccent}
        presets={ACCENT_PRESETS}
      />
      <LanguageRow axis="accent" {...row} />
      <TypefaceRow saved={saved} onOwnFont={onOwnFont} {...row} />
      <LanguageRow axis="titles" {...row} />
      <LanguageRow axis="align" {...row} />
      <LanguageRow axis="tables" {...row} />
      {BASIC_COLOR_SLOTS.filter((slot) => slot !== 'accent' && (slot !== 'ink' || inkShows || refusals.has('color.ink'))).map((slot) => (
        <ColorRow
          key={slot}
          label={t(`basics.text.${slot}`)}
          slot={color(slot)}
          editable={editable}
          refused={refusals.get(`color.${slot}`)}
          onChange={(value) => onChange((next) => void ((next.color[slot] as ColorSlot).value = value))}
        />
      ))}
    </ul>
  )
}

function LogoThumbnail({ src, paper }: { src: string | null; paper: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  return (
    <span className="border-border flex h-9 min-w-14 items-center justify-center rounded-md border px-2" style={{ backgroundColor: paper }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- the office's SVG from memory; next/image cannot load it
        <img src={src} alt={t('files.slots.logo')} className="block h-5 max-w-24 object-contain" data-testid="logo-thumbnail" />
      ) : null}
    </span>
  )
}

function TypefaceRow({ design, saved, editable, onChange, onOwnFont }: DesignProps & Pick<BasicsProps, 'saved' | 'onOwnFont'>): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const labelId = useId()
  const set = letteringOf(design)
  return (
    <li className={SETTING_ROW} data-testid="design-system-typeface">
      <div className="flex flex-wrap items-center gap-3">
        <span id={labelId} className="min-w-0 flex-1 text-sm font-medium">
          {t('type.title')}
        </span>
        {editable ? (
          <>
            <Button type="button" size="sm" variant="ghost" onClick={onOwnFont} data-attr="appearance-font-change">
              {t('basics.fonts.own')}
            </Button>
            <Select value={set} onValueChange={(lettering) => onChange((next) => chooseTypeface(next, lettering, saved))}>
              <SelectTrigger className="w-56 max-w-full max-sm:w-full" aria-labelledby={labelId} data-attr="appearance-typeface-pick">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {letteringsFor(design, saved).map((lettering) => (
                  <SelectItem key={lettering} value={lettering}>
                    <span style={{ fontFamily: faceFamily(lettering) }}>{lettering}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        ) : (
          <span className="text-sm">{set}</span>
        )}
      </div>
    </li>
  )
}
