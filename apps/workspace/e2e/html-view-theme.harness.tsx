import { createRoot } from 'react-dom/client'
import { HtmlViewFrame } from '@/features/html-views/html-view-frame'
import { I18nProvider } from '@/i18n'

declare global {
  interface Window {
    __VIEW_HTML__: string
  }
}

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="de" fixedLocale>
      <HtmlViewFrame title="Raumflächen" source={{ html: window.__VIEW_HTML__ }} />
    </I18nProvider>,
  )
