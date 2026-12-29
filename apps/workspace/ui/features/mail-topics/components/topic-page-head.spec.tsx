import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { SectionLoading } from '../../../../app/app/(shell)/projects/[id]/section-loading'
import type { ProjectTopicPageView } from '@/lib/project-topics/project-topics-wire'
import { TopicPage } from './topic-page'
import { TopicsOverview } from './topics-overview'

let pathname = '/app/projects/p1/topics/t1'

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}))

const VIEW: ProjectTopicPageView = {
  topic: { id: 't1', name: 'Fire escape', definition: null, tags: [] },
  mails: [],
  agreements: { current: null, all: [], canRevokeAgreed: false },
  canEdit: false,
  truncated: false,
} as unknown as ProjectTopicPageView

const framed = (children: React.ReactNode) => (
  <ProjectSectionFrame projectId="p1" projectName="Town house">
    {children}
  </ProjectSectionFrame>
)

describe('the head over a topic', () => {
  it('is one: the topic’s own name, under the way back to all topics', () => {
    pathname = '/app/projects/p1/topics/t1'
    render(framed(<TopicPage projectId="p1" initial={VIEW} />))
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Fire escape'])
    expect(screen.getByTestId('page-header-crumb')).toHaveTextContent(/^All topics$/)
  })

  it('stays the frame’s on the list of topics', () => {
    pathname = '/app/projects/p1/topics'
    render(framed(<TopicsOverview projectId="p1" initial={{ topics: [], canEdit: false }} />))
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByTestId('page-header-crumb')).toHaveTextContent(/^Town house$/)
  })

  it('holds its crumb and its title while the topic is on its way', () => {
    pathname = '/app/projects/p1/topics/t1'
    render(framed(<SectionLoading />))
    expect(screen.getByTestId('section-head-loading').firstElementChild?.children).toHaveLength(2)
  })
})
