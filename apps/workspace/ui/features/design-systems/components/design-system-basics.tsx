'use client'

import type { JSX } from 'react'
import { CircleCheck } from 'lucide-react'
import type { ColorSlot, FaceSlot } from '@/adapters/api/design-systems-client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { FACE_SLOTS } from '@/shared/document-design/compiler/slots.mjs'
import { ColorRow, FileSlotRow, isHex, type DesignProps } from './design-system-sections'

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

/** The light ground under a highlight: the highlight mixed into the paper, as `accentSoft` stands to `accent`. */
export function tintOf(color: string, paper: string, share = 0.12): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(channel(paper, at) + (channel(color, at) - channel(paper, at)) * share)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/** The colour slots the basics show; the rest wait under „More settings“. */
export const BASIC_COLOR_SLOTS = ['accent', 'ink', 'text'] as const

interface BasicsProps extends DesignProps {
  busy: boolean
  onUploadLogo: (file: File) => void
  onChangeFont: () => void
}

export function DesignSystemBasics({
  design,
  editable,
  refusals,
  onChange,
  busy,
  onUploadLogo,
  onChangeFont,
}: BasicsProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const logo = design.assets.logo ?? null
  const color = (slot: string) => design.color[slot] as ColorSlot
  const setColor = (slot: string) => (value: string) =>
    onChange((next) => void ((next.color[slot] as ColorSlot).value = value))
  return (
    <Card data-testid="design-system-basics">
      <CardHeader>
        <CardTitle>{t('basics.title')}</CardTitle>
        <CardDescription>{t('basics.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ul>
          <FileSlotRow
            slot="logo"
            label={t('basics.logo.title')}
            hint={
              logo ? (
                <span className="text-foreground inline-flex items-center gap-1">
                  <CircleCheck className="size-3.5" aria-hidden />
                  {t('basics.logo.present')}
                </span>
              ) : (
                t('basics.logo.hint')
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
        </ul>

        <ul className="divide-border divide-y">
          <ColorRow
            label={t('basics.accent.title')}
            hint={t('basics.accent.hint')}
            slot={color('accent')}
            editable={editable}
            refused={refusals.get('color.accent')}
            onChange={(value) =>
              onChange((next) => {
                ;(next.color.accent as ColorSlot).value = value
                const paper = (next.color.paper as ColorSlot).value
                if (isHex(value) && isHex(paper))
                  (next.color.accentSoft as ColorSlot).value = tintOf(value, paper)
              })
            }
            presets={ACCENT_PRESETS}
          />
        </ul>

        <div className="flex flex-col gap-1">
          <SectionLabel as="h3">{t('basics.text.title')}</SectionLabel>
          <ul className="divide-border divide-y">
            {(['ink', 'text'] as const).map((slot) => (
              <ColorRow
                key={slot}
                label={t(`basics.text.${slot}`)}
                slot={color(slot)}
                editable={editable}
                refused={refusals.get(`color.${slot}`)}
                onChange={setColor(slot)}
              />
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3">
          <SectionLabel as="h3">{t('basics.fonts.title')}</SectionLabel>
          <ul className="grid gap-3 sm:grid-cols-2">
            {FACE_SLOTS.filter((slot) => slot !== 'mono').map((slot) => {
              const face = (design.type as Record<string, FaceSlot>)[slot]
              return (
                <li
                  key={slot}
                  className="bg-muted flex flex-col gap-1 rounded-lg px-4 py-3"
                  data-testid={`design-system-font-${slot}`}
                >
                  <span className="text-meta text-muted-foreground">{t(`type.slots.${slot}`)}</span>
                  <span
                    className="truncate text-2xl"
                    style={{
                      fontFamily: `"${face.family}", ${face.officeFallback}, sans-serif`,
                      fontWeight: face.weight,
                    }}
                  >
                    {t('basics.fonts.sample')}
                  </span>
                  <span className="text-sm">{face.family}</span>
                </li>
              )
            })}
          </ul>
          {editable ? (
            <div>
              <Button size="sm" variant="secondary" onClick={onChangeFont}>
                {t('basics.fonts.change')}
              </Button>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
