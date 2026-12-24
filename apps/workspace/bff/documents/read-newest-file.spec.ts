/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { FileMissingError, NotFoundError } from '@/lib/api/errors'
import { readNewestFile } from './read-newest-file'

const rowsNaming = (...fileIds: string[]) => {
  const left = [...fileIds]
  return vi.fn(async () => ({ fileId: left.length > 1 ? (left.shift() as string) : left[0] }))
}
const kept = (...fileIds: string[]) =>
  vi.fn(async ({ fileId }: { fileId: string }) => {
    if (!fileIds.includes(fileId)) throw new FileMissingError()
    return `text of ${fileId}`
  })

describe('reading the file a row names while saves replace it', () => {
  it('reads the one the row names by then', async () => {
    expect(await readNewestFile(rowsNaming('first', 'second'), kept('second'))).toBe('text of second')
    expect(await readNewestFile(rowsNaming('first', 'second', 'third'), kept('third'))).toBe('text of third')
  })

  it('says the file is missing at once when the row still names it', async () => {
    const read = kept()
    await expect(readNewestFile(rowsNaming('lost'), read)).rejects.toBeInstanceOf(FileMissingError)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('gives up when every file is replaced before it is read', async () => {
    const read = kept()
    await expect(readNewestFile(rowsNaming('1', '2', '3', '4', '5'), read)).rejects.toBeInstanceOf(FileMissingError)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('leaves every other refusal as it is, also that of looking for the row again', async () => {
    const find = rowsNaming('first', 'second')
    await expect(readNewestFile(find, async () => Promise.reject(new NotFoundError()))).rejects.toBeInstanceOf(NotFoundError)
    expect(find).toHaveBeenCalledTimes(1)
    const hidden = vi.fn().mockResolvedValueOnce({ fileId: 'first' }).mockRejectedValue(new NotFoundError())
    await expect(readNewestFile(hidden, kept())).rejects.toBeInstanceOf(NotFoundError)
  })
})
