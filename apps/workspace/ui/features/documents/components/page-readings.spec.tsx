import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view/document-view'
import { mockFile, openDetails } from './document-view/document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [{ items: [] }], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

describe('DocumentView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('the "Read by" panel', () => {
    it('neither shows "On the pages" nor asks for descriptions when the document has no visual chunks', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, json: async () => ({}) } as Response)
      render(<DocumentView placement="page" file={{ ...mockFile, contentTypes: ['text'] }} projectId="proj-1" />)
      openDetails()
      expect(screen.queryByTestId('page-readings')).toBeNull()
      expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('/visual-details'))).toBe(false)
    })

    describe('turning to a page from its reading', () => {
      beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined))
      afterEach(() => vi.unstubAllGlobals())

      const withReading = (detail: Record<string, unknown>, previewUrl: string) =>
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) =>
          String(input).includes('/visual-details')
            ? ({ ok: true, json: async () => ({ details: [detail] }) } as Response)
            : ({ ok: true, json: async () => ({ url: previewUrl }) } as Response),
        )

      it('links each reading to its page where the well is the PDF viewer', async () => {
        withReading(
          { page: 7, contentType: 'drawing', drawingType: 'floor_plan', scale: '1:100', text: 'Regelgeschoss.' },
          'https://example.test/plan.pdf',
        )
        render(<DocumentView placement="page" file={{ ...mockFile, contentTypes: ['text', 'drawing'] }} projectId="proj-1" />)
        openDetails()
        expect((await screen.findByTitle('Show page 7 in the document')).tagName).toBe('BUTTON')
      })

      it('offers no page link where the well is not the PDF viewer', async () => {
        withReading(
          { page: 1, contentType: 'image', drawingType: 'photo', scale: '', text: 'Ein Baustellenfoto.' },
          'https://example.test/photo.gif',
        )
        render(
          <DocumentView placement="page"
            file={{ ...mockFile, filename: 'Baustelle.gif', contentType: 'image/gif', contentTypes: ['image'] }}
            projectId="proj-1"
          />
        )
        openDetails()
        expect(await screen.findByText('Ein Baustellenfoto.')).toBeDefined()
        expect(screen.queryByTitle(/show page/i)).toBeNull()
      })
    })

    it('asks for no descriptions when the metadata panel is off', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, json: async () => ({}) } as Response)
      render(
        <DocumentView placement="page"
          file={{ ...mockFile, contentTypes: ['text', 'drawing'] }}
          projectId="proj-1"
          showMetadataPanel={false}
        />
      )
      openDetails()
      expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('/visual-details'))).toBe(false)
    })

    const mockVisualDetails = (details: unknown[]) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/visual-details')) {
          return { ok: true, json: async () => ({ details }) } as Response
        }
        return {
          ok: true,
          json: async () => ({ url: 'https://example.test/plan.pdf' }),
        } as Response
      })
    }

    const structuredDetail = {
      page: 2,
      contentType: 'drawing',
      drawingType: 'floor_plan',
      scale: '1:100',
      segment: 0,
      text: 'Grundriss des Erdgeschosses.',
      structured: {
        schemaVersion: 4,
        registry: 'architecture+general@abc123',
        segment: {
          domain: 'architecture',
          segmentType: 'floor_plan',
          title: 'EG',
          scale: '1:100',
          summary: 'Grundriss des Erdgeschosses.',
          entityGroups: [
            {
              category: 'space',
              entities: [
                { name: 'Atelier', category: 'space', role: 'Arbeiten', measure: '24,5 m²' },
              ],
            },
            {
              category: 'site_plant',
              entities: [{ name: 'Turmkran', category: 'site_plant', role: null, measure: null }],
            },
          ],
          compositions: [
            {
              component: 'Außenwand',
              layers: [{ material: 'Stahlbeton', thickness: '20 cm', purpose: 'tragend' }],
            },
          ],
          states: [{ element: 'Bestandsmauer', state: 'existing' }],
          quantities: [
            {
              object: 'Bausubstanz erhalten',
              property: 'Anteil',
              value: '71',
              unit: '%',
              source: 'text',
              confidence: 'high',
            },
          ],
          relations: [{ subject: 'Rampe', relation: 'verbindet', object: 'Hof und Dach' }],
          annotations: [],
          source: 'visual',
          confidence: 'medium',
        },
        document: {
          title: 'Bildungscampus',
          subtitle: null,
          slogans: [],
          author: null,
          institution: null,
          supervision: null,
          location: null,
          strategies: [],
          processSteps: [],
        },
      },
    }

    it('reveals the structured analysis behind an advanced disclosure', async () => {
      mockVisualDetails([structuredDetail])
      render(
        <DocumentView placement="page"
          file={{ ...mockFile, contentTypes: ['text', 'drawing'] }}
          projectId="proj-1"
        />
      )
      openDetails()

      await screen.findByText('Grundriss des Erdgeschosses.')

      expect(screen.queryByText(/Atelier/)).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: /structured data/i }))

      expect(screen.getByText('Atelier (Arbeiten, 24,5 m²)')).toBeDefined()
      expect(screen.getByText('Spaces and uses')).toBeDefined()
      expect(screen.getByText('Site plant')).toBeDefined()
      expect(screen.getByText('Turmkran')).toBeDefined()
      expect(screen.getByText('Stahlbeton 20 cm (tragend)')).toBeDefined()
      expect(screen.getByText('Bestandsmauer: existing')).toBeDefined()
      expect(screen.getByText('Bausubstanz erhalten — Anteil')).toBeDefined()
      expect(screen.getByText('71 %')).toBeDefined()
      expect(screen.getByText('Rampe → verbindet → Hof und Dach')).toBeDefined()
      expect(screen.getByText('read from the drawing · confidence medium')).toBeDefined()
    })

    it('offers no advanced disclosure when there is nothing beyond the description', async () => {
      mockVisualDetails([
        {
          page: 1,
          contentType: 'image',
          drawingType: '',
          scale: '',
          segment: 0,
          text: 'Ein Baustellenfoto.',
          structured: {
            schemaVersion: 4,
            registry: 'architecture+general@abc123',
            segment: {
              domain: 'general',
              segmentType: 'photo',
              title: null,
              scale: null,
              summary: 'Ein Baustellenfoto.',
              entityGroups: [],
              compositions: [],
              states: [],
              quantities: [],
              relations: [],
              annotations: [],
              source: null,
              confidence: null,
            },
            document: {
              title: null,
              subtitle: null,
              slogans: [],
              author: null,
              institution: null,
              supervision: null,
              location: null,
              strategies: [],
              processSteps: [],
            },
          },
        },
      ])
      render(
        <DocumentView placement="page"
          file={{ ...mockFile, contentTypes: ['text', 'image'] }}
          projectId="proj-1"
        />
      )
      openDetails()

      await screen.findByText('Ein Baustellenfoto.')

      expect(screen.queryByRole('button', { name: /structured data/i })).toBeNull()
    })

    it('still renders a chunk indexed before the structured schema', async () => {
      mockVisualDetails([
        {
          page: 1,
          contentType: 'drawing',
          drawingType: 'schnitt',
          scale: '1:50',
          text: 'Ein Schnitt.',
        },
      ])
      render(
        <DocumentView placement="page"
          file={{ ...mockFile, contentTypes: ['text', 'drawing'] }}
          projectId="proj-1"
        />
      )
      openDetails()

      expect(await screen.findByText('Ein Schnitt.')).toBeDefined()
      expect(screen.queryByRole('button', { name: /structured data/i })).toBeNull()
    })
  })
})
