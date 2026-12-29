import { Suspense, lazy, type ReactElement, type ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { onTestFinished } from 'vitest'

const PAGE = 'the page from the server'
const SETTLES_WITHIN_MS = 400

/** Hydrates a shell around a page whose code never arrives, and says whether React kept the server's HTML for it. */
export async function hydrateBeforeThePageArrives(shell: (page: ReactNode) => ReactElement): Promise<{ container: HTMLElement; pageStayed: () => boolean }> {
  const Arrived = (): ReactElement => <p>{PAGE}</p>
  const Waiting = lazy(() => new Promise<{ default: typeof Arrived }>(() => {}))
  const tree = (Page: typeof Arrived | typeof Waiting): ReactElement =>
    shell(
      <main>
        <Suspense fallback={<p>the placeholder</p>}>
          <Page />
        </Suspense>
      </main>
    )

  const container = document.createElement('div')
  container.innerHTML = renderToString(tree(Arrived))
  document.body.append(container)
  const serverPage = [...container.querySelectorAll('p')].find((paragraph) => paragraph.textContent === PAGE)

  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const wrapped = environment.IS_REACT_ACT_ENVIRONMENT
  environment.IS_REACT_ACT_ENVIRONMENT = false
  const root = hydrateRoot(container, tree(Waiting), { onRecoverableError: () => {} })
  await new Promise((resolve) => setTimeout(resolve, SETTLES_WITHIN_MS))
  onTestFinished(() => {
    root.unmount()
    container.remove()
    environment.IS_REACT_ACT_ENVIRONMENT = wrapped
  })
  return { container, pageStayed: () => serverPage !== undefined && container.contains(serverPage) && serverPage.style.display !== 'none' }
}
