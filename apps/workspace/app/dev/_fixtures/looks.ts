import standard from '@/shared/document-design/default/design.json'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'

interface LookInput {
  name: string
  family: string
  weight: number
  titleSize: number
  color: Record<string, string>
  series: [string, string, string]
  language: Record<string, string>
}

function look({ name, family, weight, titleSize, color, series, language }: LookInput): DesignJson {
  const design = { ...(structuredClone(standard) as unknown as DesignJson), name, language }
  for (const [slot, value] of Object.entries(color)) (design.color[slot] as ColorSlot).value = value
  design.color.series = series.map((value) => ({ value, usage: 'A series in a chart.' }))
  const type = design.type as Record<string, FaceSlot> & { print: { title: { size: number } } }
  type.heading = { ...type.heading, family, weight }
  type.body = { ...type.body, family }
  type.print.title.size = titleSize
  return design
}

/** A mark as an office would upload it. */
export const OFFICE_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 98 32"><path d="M2 30V2h28v28zM2 30 30 2M16 16v14" fill="none" stroke="#14120f" stroke-width="3"/><text x="42" y="22" font-family="Helvetica,Arial,sans-serif" font-weight="700" font-size="15" letter-spacing="1.5" fill="#14120f">NORD</text></svg>`

export const STANDARD_LOOK = standard as unknown as DesignJson

export const OFFICE_LOOKS: readonly DesignJson[] = [
  look({
    name: 'Atelier Nord',
    family: 'Archivo',
    weight: 600,
    titleSize: 30,
    color: { accent: '#d13a1e', accentSoft: '#fbe8e3' },
    series: ['#0f0e0d', '#8a8784', '#c9c6c2'],
    language: { titles: 'strong', align: 'left', accent: 'figures', tables: 'lines', logo: 'top-right', figures: 'band', corners: 'square' },
  }),
  look({
    name: 'Büro Testwerk',
    family: 'Source Serif 4',
    weight: 400,
    titleSize: 28,
    color: { paper: '#fbf9f4', ink: '#23302a', text: '#38443e', accent: '#1f6b52', accentSoft: '#e6efe9', band: '#f0ece2', line: '#e3ddd0' },
    series: ['#1f6b52', '#8aa79a', '#cdbf9f'],
    language: { titles: 'quiet', align: 'center', accent: 'titles', tables: 'bands', logo: 'top-left', figures: 'plain', corners: 'round' },
  }),
  look({
    name: 'Planwerk Süd',
    family: 'IBM Plex Sans',
    weight: 600,
    titleSize: 22,
    color: { ink: '#10233f', text: '#2b3a50', accent: '#1d4ed8', accentSoft: '#e7edfb', band: '#eef2f7', line: '#dde4ee' },
    series: ['#10233f', '#5f86c9', '#b7c7e2'],
    language: { titles: 'strong', align: 'left', accent: 'findings', tables: 'head', logo: 'bottom-left', figures: 'band', corners: 'square' },
  }),
]
