import { render, screen } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { StorageUsageCard } from './storage-usage-card'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const GB = 1e9

describe('StorageUsageCard', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          usage: {
            project: { bytes: 38.4 * GB, documents: 1284 },
            archiv: { bytes: 2.6 * GB, documents: 96 },
            total: { bytes: 41 * GB, documents: 1380 },
          },
          quotaBytes: 50 * GB,
          effectiveMaxUploadFileBytes: 250e6,
        })
      )
    )
  })

  test('names the organization upload limit, read-only, beside the quota', async () => {
    render(<StorageUsageCard />)

    expect(await screen.findByTestId('storage-max-file-size')).toHaveTextContent('250 MB')
    expect(screen.getByText('Largest file per upload')).toBeDefined()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(
      screen.getByText(new RegExp(String.raw`storage quota and the largest file you can upload are set by ${PRODUCT_NAME}`))
    ).toBeDefined()
  })

  test('draws a bar only where a quota says how full the storage is', async () => {
    const view = render(<StorageUsageCard />)
    expect(await screen.findByTestId('storage-meter-within')).toBeInTheDocument()
    view.unmount()

    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        usage: { project: { bytes: 53_000, documents: 9 }, total: { bytes: 53_000, documents: 9 } },
        quotaBytes: null,
        effectiveMaxUploadFileBytes: 250e6,
      })
    )
    render(<StorageUsageCard />)
    expect(await screen.findByText(/no quota/)).toBeInTheDocument()
    expect(screen.queryByTestId('storage-meter-within')).toBeNull()
  })
})
