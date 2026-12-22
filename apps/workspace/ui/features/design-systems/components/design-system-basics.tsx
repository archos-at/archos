'use client'

import { useId, type JSX } from 'react'
import { CircleCheck } from 'lucide-react'
import type { ColorSlot, FaceSlot } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { accentGround } from '@/shared/document-design/compiler/accent-ground.mjs'
import { faceFamily } from '../lib/look-drawing'
import { chooseTypeface, familiesFor } from '../lib/typeface-choice'
import { ColorRow, FileSlotRow, RefusalNote, SETTING_ROW, isHex, type DesignProps } from './design-system-sections'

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

/** The colour slots the first rows show; the rest wait under „More settings“. */
export const BASIC_COLOR_SLOTS = ['accent', 'ink', 'text'] as const

interface BasicsProps extends DesignProps {
  busy: boolean
  onUploadLogo: (file: File) => void
  onOwnFont: () => void
}

export function DesignSystemBasics({
  design,
  editable,
  refusals,
  onChange,
  busy,
  onUploadLogo,
  onOwnFont,
}: BasicsProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const logo = design.assets.logo ?? null
  const color = (slot: string) => design.color[slot] as ColorSlot
  const setAccent = (value: string) =>
    onChange((next) => {
      ;(next.color.accent as ColorSlot).value = value
      const paper = (next.color.paper as ColorSlot).value
      const text = (next.color.text as ColorSlot).value
      if ([value, paper, text].every(isHex))
        (next.color.accentSoft as ColorSlot).value = accentGround({ paper, text, accent: value })
    })
  return (
    <ul className="divide-border divide-y" data-testid="design-system-basics">
      <FileSlotRow
        slot="logo"
        label={t('files.slots.logo')}
        hint={
          logo ? (
            <span className="text-foreground inline-flex items-center gap-1">
              <CircleCheck className="size-3.5" aria-hidden />
              {t('basics.logo.present')}
            </span>
          ) : editable ? (
            'SVG'
          ) : (
            t('files.none')
          )
        }
        path={logo}
        accept=".svg"
        editable={editable}
        busy={busy}
        refused={refusals.get('assets.logo')}
        onUpload={onUploadLogo}
        onRemove={() => onChange((next) => void (next.assets.logo = null))}
      />
      <ColorRow
        label={t('basics.accent.title')}
        slot={color('accent')}
        editable={editable}
        refused={refusals.get('color.accent')}
        onChange={setAccent}
        presets={ACCENT_PRESETS}
      />
      {(['ink', 'text'] as const).map((slot) => (
        <ColorRow
          key={slot}
          label={t(`basics.text.${slot}`)}
          slot={color(slot)}
          editable={editable}
          refused={refusals.get(`color.${slot}`)}
          onChange={(value) => onChange((next) => void ((next.color[slot] as ColorSlot).value = value))}
        />
      ))}
      <TypefaceRow
        design={design}
        editable={editable}
        refusals={refusals}
        onChange={onChange}
        onOwnFont={onOwnFont}
      />
    </ul>
  )
}

function TypefaceRow({
  design,
  editable,
  refusals,
  onChange,
  onOwnFont,
}: DesignProps & { onOwnFont: () => void }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const labelId = useId()
  const { heading, body } = design.type as Record<string, FaceSlot>
  const set = heading.family === body.family ? heading.family : `${heading.family} / ${body.family}`
  const families = heading.family === body.family ? familiesFor(design) : [set, ...familiesFor(design)]
  return (
    <li className={SETTING_ROW} data-testid="design-system-typeface">
      <div className="flex flex-wrap items-center gap-3">
        <span id={labelId} className="min-w-0 flex-1 text-sm font-medium">
          {t('type.title')}
        </span>
        {editable ? (
          <>
            <Button size="sm" variant="ghost" onClick={onOwnFont} data-attr="appearance-font-change">
              {t('basics.fonts.own')}
            </Button>
            <Select value={set} onValueChange={(family) => onChange((next) => chooseTypeface(next, family))}>
              <SelectTrigger className="w-52 max-sm:w-full" aria-labelledby={labelId} data-attr="appearance-typeface-pick">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {families.map((family) => (
                  <SelectItem key={family} value={family} disabled={family === set && set.includes(' / ')}>
                    <span style={{ fontFamily: faceFamily(family) }}>{family}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        ) : (
          <span className="text-sm">{set}</span>
        )}
      </div>
      <RefusalNote problems={refusals.get('type.heading') ?? refusals.get('type.body')} />
    </li>
  )
}
