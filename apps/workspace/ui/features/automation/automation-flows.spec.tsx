import { Activity, forwardRef, useSyncExternalStore, type AnchorHTMLAttributes, type JSX, type MouseEvent } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { automationFetch, AUTOMATION_PROJECT_ID, FIXTURE_TEMPLATES, fixtureTasks } from '@/app/dev/_fixtures/automation'

// The Automation pages as a person walks them, against the backend of the /dev/automation preview
// (`automationFetch`): every component, client and URL is the real one; only Next's router is this file's.
const PLACES = {
  tasks: `/app/projects/${AUTOMATION_PROJECT_ID}/automation`,
  recommended: `/app/projects/${AUTOMATION_PROJECT_ID}/automation/recommended`,
  skills: `/app/projects/${AUTOMATION_PROJECT_ID}/settings/skills`,
}

const route = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    href: () => `${window.location.pathname}${window.location.search}`,
    go(href: string, how: 'push' | 'replace') {
      window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', href)
    },
    hearHistory() {
      for (const how of ['pushState', 'replaceState'] as const) {
        const write = window.history[how].bind(window.history)
        window.history[how] = (...args) => {
          write(...args)
          listeners.forEach((listener) => listener())
        }
      }
    },
  }
})

route.hearHistory()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: (href: string) => route.go(href, 'push'),
    replace: (href: string) => route.go(href, 'replace'),
    refresh: () => {},
    back: () => window.history.back(),
    forward: () => window.history.forward(),
    prefetch: () => {},
  }),
  usePathname: () => new URL(useSyncExternalStore(route.subscribe, route.href), window.location.origin).pathname,
  useSearchParams: () => new URL(useSyncExternalStore(route.subscribe, route.href), window.location.origin).searchParams,
}))

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; replace?: boolean; prefetch?: boolean; scroll?: boolean; onNavigate?: (event: { preventDefault: () => void }) => void }

vi.mock('next/link', () => ({
  default: forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, replace, prefetch: _prefetch, scroll: _scroll, onNavigate, onClick, ...rest }, ref) {
    const follow = (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event)
      if (event.defaultPrevented) return
      event.preventDefault()
      let kept = false
      onNavigate?.({ preventDefault: () => (kept = true) })
      if (!kept) route.go(href, replace ? 'replace' : 'push')
    }
    return <a ref={ref} href={href} onClick={follow} {...rest} />
  }),
}))

const { AutomationPanel } = await import('./components/automation-panel')
const { RecommendedPanel } = await import('./components/recommended-panel')
const { SkillsSection } = await import('@/features/skills/components/skills-section')
const { ProjectSectionFrame } = await import('@/components/shell/project-section-frame')

function AutomationRoutes(): JSX.Element {
  const pathname = new URL(useSyncExternalStore(route.subscribe, route.href), window.location.origin).pathname
  return (
    <ProjectSectionFrame projectId={AUTOMATION_PROJECT_ID} projectName="Wohnbau Seestadt C4">
      {pathname === PLACES.recommended ? (
        <RecommendedPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
      ) : pathname === PLACES.skills ? (
        <SkillsSection holder="project" projectId={AUTOMATION_PROJECT_ID} canWrite />
      ) : (
        <AutomationPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
      )}
    </ProjectSectionFrame>
  )
}

let consoleErrors: unknown[][] = []
let unexpectedRequests: string[] = []
let held: { path: string; release: () => void; gate: Promise<void> } | null = null

beforeEach(() => {
  consoleErrors = []
  unexpectedRequests = []
  held = null
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args)
  })
  const backend = automationFetch(async (input) => {
    unexpectedRequests.push(String(input instanceof Request ? input.url : input))
    return Response.json({ error: 'not in the automation fixture' }, { status: 404 })
  })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (held && new URL(raw, window.location.origin).pathname === held.path) await held.gate
    return backend(input, init)
  })
})

afterEach(() => {
  held?.release()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

function open(place: keyof typeof PLACES) {
  window.history.replaceState(null, '', PLACES[place])
  return render(<AutomationRoutes />)
}

function expectCleanConsole() {
  expect(consoleErrors.map((args) => args.map(String).join(' '))).toEqual([])
  expect(unexpectedRequests).toEqual([])
}

function holdResponse(path: string): () => void {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  held = { path, gate, release }
  return () => {
    held = null
    release()
  }
}

/** The place the section nav marks: exactly one link is the current page, and the word rule stands under it alone. */
function markedPlace(): string {
  const nav = screen.getByTestId('automation-places')
  const current = within(nav)
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
  expect(current).toHaveLength(1)
  const rules = nav.querySelectorAll('[data-slot="section-nav-word-rule"]')
  expect(rules).toHaveLength(1)
  expect(current[0]).toContainElement(rules[0] as HTMLElement)
  return current[0].textContent ?? ''
}

function placeLink(name: string): HTMLElement {
  return within(screen.getByTestId('automation-places')).getByRole('link', { name })
}

function visibleTemplateIds(): string[] {
  return screen.getAllByTestId('template-card').map((card) => card.getAttribute('data-template-id') ?? '')
}

function boardTaskNames(): string[] {
  return within(screen.getByTestId('task-board'))
    .queryAllByTestId('task-board-row')
    .map((row) => row.querySelector('.text-name')?.textContent ?? '')
}

async function upcomingTimes(previous?: string): Promise<string> {
  let text = ''
  await waitFor(() => {
    const items = within(screen.getByTestId('wizard-upcoming')).getAllByRole('listitem')
    text = items.map((item) => item.textContent).join(' | ')
    if (previous !== undefined) expect(text).not.toBe(previous)
  })
  return text
}

function openMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
}

describe('the section nav: Tasks, Recommended, Skills', () => {
  test('moves its one rule to the place opened, and each place renders without a console error', async () => {
    open('tasks')
    await screen.findByTestId('task-board')
    await waitFor(() => expect(boardTaskNames()).toContain('Bauteil B gegen OIB-RL 2 und 4'))
    expect(markedPlace()).toBe('Tasks')

    fireEvent.click(placeLink('Recommended'))
    await screen.findByTestId('recommended-panel')
    await waitFor(() => expect(screen.getAllByTestId('template-card').length).toBeGreaterThan(0))
    expect(markedPlace()).toBe('Recommended')

    fireEvent.click(placeLink('Tasks'))
    await screen.findByTestId('task-board')
    expect(markedPlace()).toBe('Tasks')

    fireEvent.click(placeLink('Recommended'))
    await screen.findByTestId('recommended-panel')
    expect(markedPlace()).toBe('Recommended')

    expect(placeLink('Skills')).toHaveAttribute('href', PLACES.skills)
    fireEvent.click(placeLink('Skills'))
    const skills = await screen.findByTestId('skills-section-project')
    expect(await within(skills).findByText('listen-abgleich')).toBeInTheDocument()

    expectCleanConsole()
  })
})

function PagesKeptMountedWhileHidden(): JSX.Element {
  const pathname = new URL(useSyncExternalStore(route.subscribe, route.href), window.location.origin).pathname
  const onTasks = pathname === PLACES.tasks
  return (
    <>
      <Activity mode={onTasks ? 'visible' : 'hidden'}>
        <div data-testid="tasks-page" data-shown={onTasks}>
          <ProjectSectionFrame projectId={AUTOMATION_PROJECT_ID} projectName="Wohnbau Seestadt C4">
            <AutomationPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
          </ProjectSectionFrame>
        </div>
      </Activity>
      <Activity mode={onTasks ? 'hidden' : 'visible'}>
        <div data-testid="recommended-page" data-shown={!onTasks}>
          <ProjectSectionFrame projectId={AUTOMATION_PROJECT_ID} projectName="Wohnbau Seestadt C4">
            <RecommendedPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs />
          </ProjectSectionFrame>
        </div>
      </Activity>
    </>
  )
}

function shownPage() {
  return within(screen.getAllByTestId(/^(tasks|recommended)-page$/).find((page) => page.dataset.shown === 'true')!)
}

describe('setting up a template, and the Tasks tab', () => {
  const setUp = `${PLACES.recommended}?template=${encodeURIComponent(FIXTURE_TEMPLATES[0].id)}`

  test('Set up opens the form at once in Recommended, and never by way of the tasks', async () => {
    open('recommended')
    const link = (await screen.findAllByTestId('template-set-up'))[0]
    fireEvent.click(link)
    expect(screen.getByTestId('wizard-step-task')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe(setUp)
    expect(markedPlace()).toBe('Recommended')
    expect(screen.queryByTestId('tasks-panel')).not.toBeInTheDocument()
  })

  test('a link to a setup shows neither the cards nor the tasks while its template loads', async () => {
    window.history.replaceState(null, '', setUp)
    render(<AutomationRoutes />)
    expect(screen.getByTestId('template-setup')).toBeInTheDocument()
    expect(screen.queryByTestId('recommended-category-all')).not.toBeInTheDocument()
    await screen.findByTestId('wizard-step-task')
  })

  test.each(['wizard-leave', 'Cancel'])('%s leads back to the templates, and Tasks from there to the list', async (way) => {
    window.history.replaceState(null, '', setUp)
    render(<PagesKeptMountedWhileHidden />)
    await waitFor(() => expect(shownPage().getByTestId('wizard-step-task')).toBeInTheDocument())
    fireEvent.click(way === 'Cancel' ? shownPage().getByRole('button', { name: way }) : screen.getByTestId(way))
    expect(shownPage().getAllByTestId('template-card').length).toBeGreaterThan(0)
    fireEvent.click(shownPage().getByRole('link', { name: 'Tasks' }))
    expect(shownPage().getByTestId('tasks-view')).toHaveAttribute('data-view', 'board')
    expect(shownPage().queryByTestId('wizard-step-task')).not.toBeInTheDocument()
  })

  test('a new task left for Recommended is closed when Tasks is opened again', async () => {
    window.history.replaceState(null, '', PLACES.tasks)
    render(<PagesKeptMountedWhileHidden />)
    fireEvent.click(await screen.findByTestId('tasks-new'))
    expect(shownPage().getByTestId('wizard-step-task')).toBeInTheDocument()
    fireEvent.click(shownPage().getByRole('link', { name: 'Recommended' }))
    fireEvent.click(shownPage().getByRole('link', { name: 'Tasks' }))
    expect(shownPage().getByTestId('tasks-view')).toHaveAttribute('data-view', 'board')
  })

  test('Tasks leads to the list out of a new task, whose form has the address of the list', async () => {
    open('tasks')
    fireEvent.click(await screen.findByTestId('tasks-new'))
    await screen.findByTestId('wizard-step-task')
    fireEvent.click(placeLink('Tasks'))
    expect(screen.getByTestId('tasks-view')).toHaveAttribute('data-view', 'board')
  })

  test('Tasks leads to the list out of a task’s own page, and its address shows no list before the task', async () => {
    window.history.replaceState(null, '', `${PLACES.tasks}?schedule=${fixtureTasks()[0].id}`)
    render(<AutomationRoutes />)
    expect(screen.getByTestId('task-page-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('task-board')).not.toBeInTheDocument()
    await screen.findByTestId('task-page')
    fireEvent.click(placeLink('Tasks'))
    expect(screen.getByTestId('tasks-view')).toHaveAttribute('data-view', 'board')
  })

  test('an address of a task that is gone shows the list', async () => {
    window.history.replaceState(null, '', `${PLACES.tasks}?schedule=gone`)
    render(<AutomationRoutes />)
    await waitFor(() => expect(screen.getByTestId('tasks-view')).toHaveAttribute('data-view', 'board'))
  })
})

describe('Recommended: the templates and their filters', () => {
  const builtinAndOffice = FIXTURE_TEMPLATES.map((template) => template.id)
  const ofCategory = (category: string) => FIXTURE_TEMPLATES.filter((template) => template.category === category).map((template) => template.id)

  test('All, Compare and Check each show exactly their templates, and the office section says how to add one', async () => {
    open('recommended')
    await waitFor(() => expect(visibleTemplateIds()).toEqual(builtinAndOffice))
    const filters = screen.getByRole('group', { name: 'Filter templates' })
    const office = screen.getByTestId('recommended-office')
    expect(within(office).getByRole('heading', { name: 'From your office' })).toBeInTheDocument()
    expect(office).toHaveTextContent('Any task can be saved as a template for every project.')
    expect(office).toHaveTextContent('Open a task and choose “More” › “Save as a template for every project”.')

    fireEvent.click(within(filters).getByRole('button', { name: 'Compare' }))
    await waitFor(() => expect(visibleTemplateIds()).toEqual(ofCategory('compare')))
    expect(ofCategory('compare').length).toBeGreaterThan(0)
    expect(within(filters).getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(filters).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(within(filters).getByRole('button', { name: 'Check' }))
    await waitFor(() => expect(visibleTemplateIds()).toEqual(ofCategory('check')))
    expect(ofCategory('check').length).toBeGreaterThan(0)
    expect(within(filters).getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(within(filters).getByRole('button', { name: 'All' }))
    await waitFor(() => expect(visibleTemplateIds()).toEqual(builtinAndOffice))
    expect(screen.getByTestId('recommended-office')).toHaveTextContent('From your office')

    expectCleanConsole()
  })
})

describe('a task from the wizard to its deletion', () => {
  test('Task → When (Once, Recurring at every rhythm, Manual only) → Review, then its page, then More › Delete', async () => {
    open('tasks')
    await waitFor(() => expect(boardTaskNames()).toHaveLength(fixtureTasks().length))
    const before = boardTaskNames()

    fireEvent.click(screen.getByTestId('tasks-new'))
    await screen.findByTestId('wizard-step-task')
    const prompt = document.getElementById('wizard-prompt') as HTMLTextAreaElement
    fireEvent.change(prompt, { target: { value: 'Prüfe die Fluchtwege im Erdgeschoss von Bauteil B.' } })
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Fluchtwege EG prüfen' } })
    await waitFor(() => expect(screen.getByTestId('wizard-next')).toBeEnabled())
    fireEvent.click(screen.getByTestId('wizard-next'))

    await screen.findByTestId('wizard-step-schedule')
    expect(screen.getByTestId('cadence-recurring')).toHaveAttribute('aria-checked', 'true')
    let times = await upcomingTimes()
    for (const frequency of ['hourly', 'daily', 'weekly', 'monthly']) {
      fireEvent.click(screen.getByTestId(`wizard-frequency-${frequency}`))
      expect(screen.getByTestId(`wizard-frequency-${frequency}`)).toHaveAttribute('aria-checked', 'true')
      times = await upcomingTimes(times)
    }

    fireEvent.click(screen.getByTestId('cadence-once'))
    expect(screen.getByTestId('cadence-once')).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(within(screen.getByTestId('wizard-upcoming')).getAllByRole('listitem')).toHaveLength(1))

    fireEvent.click(screen.getByTestId('cadence-manual'))
    expect(screen.getByTestId('cadence-manual')).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(screen.queryByTestId('wizard-upcoming')).not.toBeInTheDocument())
    fireEvent.click(screen.getByTestId('wizard-next'))

    const review = await screen.findByTestId('wizard-step-review')
    expect(within(review).getByText('Fluchtwege EG prüfen')).toBeInTheDocument()
    expect(within(review).getByText('Manual only')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))

    const page = await screen.findByTestId('task-page')
    const header = within(page).getByTestId('task-header')
    expect(within(header).getByRole('heading', { level: 2 })).toHaveTextContent('Fluchtwege EG prüfen')
    expect(within(header).getAllByRole('button', { name: /^Run/ })).toHaveLength(1)
    expect(within(header).getByTestId('task-page-rerun-latest')).toHaveTextContent('Run now')
    expect(within(header).queryByTestId('task-page-rerun-options')).not.toBeInTheDocument()
    expect(within(page).getByTestId('task-basis')).toBeInTheDocument()
    expect(within(page).getByRole('region', { name: 'Runs' })).toBeInTheDocument()

    openMenu(within(header).getByTestId('task-page-more'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete task' })
    expect(dialog).toHaveTextContent('Fluchtwege EG prüfen')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete task' }))

    await waitFor(() => expect(screen.getByTestId('tasks-view')).toHaveAttribute('data-view', 'board'))
    await waitFor(() => expect(boardTaskNames()).toEqual(before))
    expect(window.location.search).toBe('')

    expectCleanConsole()
  })
})

describe('a run page', () => {
  test('shows the request, the result and what to do next, and never the previous run’s report while the next one loads', async () => {
    open('tasks')
    fireEvent.click(await screen.findByTestId('task-board-runs'))
    await screen.findByTestId('task-runs-page')
    fireEvent.click(await screen.findByRole('button', { name: /Stellplatznachweis Bauteil B/ }))

    const page = await screen.findByTestId('run-page')
    expect(within(page).getByRole('heading', { level: 2 })).toHaveTextContent('Stellplatznachweis Bauteil B')
    expect(within(page).getByRole('region', { name: 'Request' })).toHaveTextContent('Prüfe, ob die Stellplätze in der Tiefgarage')
    const result = within(page).getByTestId('run-result')
    expect(await within(result).findByTestId('run-result-report')).toHaveTextContent('Die Stellplätze reichen')
    expect(within(result).getByTestId('run-result-actions')).toBeInTheDocument()
    expect(within(page).getByTestId('run-page-promote')).toHaveTextContent('Save as a task')

    fireEvent.click(within(page).getByTestId('run-page-back'))
    await screen.findByTestId('task-runs-page')
    fireEvent.click(await screen.findByRole('button', { name: /Belichtung Bauteil A/ }))
    const next = await screen.findByTestId('run-page')
    expect(await within(next).findByTestId('run-result-report')).toHaveTextContent('Zwei Räume sind zu knapp belichtet')

    const release = holdResponse(`/api/projects/${AUTOMATION_PROJECT_ID}/runs/r-chat-1`)
    act(() => {
      window.history.replaceState(null, '', `${PLACES.tasks}?task=r-chat-1`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    const back = screen.getByTestId('run-page')
    await waitFor(() => expect(within(back).getByRole('heading', { level: 2 })).toHaveTextContent('Stellplatznachweis Bauteil B'))
    expect(within(back).getByTestId('run-result-loading')).toBeInTheDocument()
    expect(back).not.toHaveTextContent('Zwei Räume sind zu knapp belichtet')
    expect(within(back).queryByTestId('run-result-report')).not.toBeInTheDocument()

    await act(async () => release())
    expect(await within(back).findByTestId('run-result-report')).toHaveTextContent('Die Stellplätze reichen')
    expect(back).not.toHaveTextContent('Zwei Räume sind zu knapp belichtet')

    expectCleanConsole()
  })
})
