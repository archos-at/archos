import { createRoot } from 'react-dom/client'
import { CHAT_COLUMN, THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { TooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/i18n'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer/MarkdownRenderer'

const ROOMS = [
  ['E.01 Vorraum', 'Verkehrsfläche', '6,85 m²'],
  ['E.02 Wohnen/Essen', 'Aufenthaltsraum', '32,40 m²'],
  ['E.03 Hauswirtschaftsraum', 'Nebenraum', '5,60 m²'],
  ['E.04 Fahrradabstellraum', 'Nebenraum', '9,80 m²'],
  ['E.05 Haustechnikraum', 'Technikraum', '7,30 m²'],
  ...Array.from({ length: 15 }, (_, index) => [`E.${String(index + 6).padStart(2, '0')} Zimmer`, 'Aufenthaltsraum', `${12 + index},40 m²`]),
]
const rows = (head: readonly string[], body: readonly (readonly string[])[]): string =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map((row) => `| ${row.join(' | ')} |`)].join('\n')

const TABLES = {
  rooms: rows(['Raum', 'Nutzung', 'Fläche'], ROOMS),
  wide: rows(
    ['Raum', 'Nutzung', 'Boden', 'Wand', 'Decke', 'Fenster'],
    ROOMS.map(([room, use]) => [room, use, 'Eichenparkett', 'Dispersion', 'Gipskarton', 'Holz-Alu'])
  ),
} as const

const wanted = new URL(location.href).searchParams.get('table') as keyof typeof TABLES
const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="de" fixedLocale>
      <TooltipProvider>
        <main className={CHAT_COLUMN}>
          <div className={`${THREAD_COLUMN} ${THREAD_GUTTER}`}>
            <MarkdownRenderer content={TABLES[wanted]} />
          </div>
        </main>
      </TooltipProvider>
    </I18nProvider>
  )
