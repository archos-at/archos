import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { Skeleton } from '@/components/ui/skeleton'
import { LoadingHandover } from './loading-handover'

let faded: string[] = []
let moving = false

beforeEach(() => {
  faded = []
  moving = false
  HTMLElement.prototype.animate = function (this: HTMLElement) {
    faded.push(this.textContent || this.getAttribute('alt') || '')
    return {} as Animation
  }
  HTMLElement.prototype.getAnimations = () => (moving ? [{} as Animation] : [])
})

afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations
  vi.restoreAllMocks()
})

const View = ({ rows, extra }: { rows: string[] | null; extra?: string }) => (
  <>
    <LoadingHandover />
    <section>
      {rows === null ? <Skeleton /> : rows.map((row) => <p key={row}>{row}</p>)}
      {extra && <p>{extra}</p>}
    </section>
  </>
)

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

test('what takes the place of a skeleton fades in', async () => {
  const { rerender } = render(<View rows={null} />)
  rerender(<View rows={['Ground floor', 'First floor']} />)
  await waitFor(() => expect(faded).toEqual(['Ground floor', 'First floor']))
})

test('what is added where nothing was loading does not', async () => {
  const { rerender } = render(<View rows={['Ground floor']} />)
  rerender(<View rows={['Ground floor']} extra="Roof" />)
  await settled()
  expect(faded).toEqual([])
})

test('what brings its own movement keeps it', async () => {
  const { rerender } = render(<View rows={null} />)
  moving = true
  rerender(<View rows={['Ground floor']} />)
  await settled()
  expect(faded).toEqual([])
})

test('one skeleton in the place of another does not', async () => {
  const Skeletons = ({ page }: { page: number }) => (
    <>
      <LoadingHandover />
      <Skeleton key={page} />
    </>
  )
  const { rerender } = render(<Skeletons page={1} />)
  rerender(<Skeletons page={2} />)
  await settled()
  expect(faded).toEqual([])
})

const Picture = ({ shown, held = false, hidden = false }: { shown: boolean; held?: boolean; hidden?: boolean }) => (
  <>
    <LoadingHandover />
    {/* oxlint-disable-next-line nextjs/no-img-element -- the plain element is what is watched */}
    {shown && <img alt="Section" src="/section.png" style={hidden ? { opacity: 0 } : undefined} ref={(image) => void (image && Object.defineProperty(image, 'complete', { value: held }))} />}
  </>
)

const seePicture = async (props: { held?: boolean; hidden?: boolean }) => {
  const { rerender } = render(<Picture shown={false} />)
  rerender(<Picture shown {...props} />)
  await settled()
  fireEvent.load(screen.getByRole('img', { hidden: true }))
}

test('a picture that had to be fetched fades in once it is there', async () => {
  await seePicture({})
  expect(faded).toEqual(['Section'])
  fireEvent.load(screen.getByRole('img'))
  expect(faded).toEqual(['Section'])
})

test('a picture the browser already holds stands there at once', async () => {
  await seePicture({ held: true })
  expect(faded).toEqual([])
})

test('a picture that shows itself is left to it', async () => {
  await seePicture({ hidden: true })
  expect(faded).toEqual([])
})

test('rows that only change places around one that is loading do not', async () => {
  const Queue = ({ files }: { files: string[] }) => (
    <>
      <LoadingHandover />
      <ul>
        {files.map((file) => (
          <li key={file}>
            {file}
            {file === 'plan.pdf' && <Skeleton />}
          </li>
        ))}
      </ul>
    </>
  )
  const { rerender } = render(<Queue files={['plan.pdf', 'section.pdf', 'roof.pdf']} />)
  rerender(<Queue files={['roof.pdf', 'plan.pdf', 'section.pdf']} />)
  await settled()
  expect(faded).toEqual([])
})

test('a title the placeholder already showed stays still while the rest of the page fades in', async () => {
  const Page = ({ read }: { read: boolean }) => (
    <>
      <LoadingHandover />
      <main>
        {read ? (
          <div key="page">
            <header data-slot="page-header">People</header>
            <p>Twelve members</p>
          </div>
        ) : (
          <div key="placeholder" aria-busy="true">
            <header data-slot="page-header">People</header>
            <Skeleton />
          </div>
        )}
      </main>
    </>
  )
  const { rerender } = render(<Page read={false} />)
  rerender(<Page read />)
  await waitFor(() => expect(faded).toEqual(['Twelve members']))
})
