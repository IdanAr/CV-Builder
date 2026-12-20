// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { favoritesFirst, toCvRow, type CvRow } from './cv-row'
import { CvLibrary } from './CvLibrary'
import { useToastStore } from '@/lib/stores/toast.store'

const routerPush = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, refresh: vi.fn() }),
}))
vi.mock('./CvThumbnail', () => ({ CvThumbnail: () => <div data-testid="thumb" /> }))

function cv(id: string, title: string, day: number, extra: Record<string, unknown> = {}): CvRow {
  return toCvRow(
    {
      _id: id,
      title,
      data: {},
      meta: {},
      sectionsFilledCount: 1,
      formatScore: 10,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: `2026-10-0${day}T00:00:00.000Z`,
      ...extra,
    },
    { kind: 'none' }
  )
}

// Edited descending: Delta, Gamma, Beta, Alpha.
const ROWS = [
  cv('d', 'Delta', 4),
  cv('c', 'Gamma', 3, { isFavorite: true }),
  cv('b', 'Beta', 2),
  cv('a', 'Alpha', 1, { isFavorite: true }),
]

const tableTitles = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('link')[0].textContent)

const star = (title: string) => screen.getByRole('button', { name: `Favorite ${title}` })

describe('favoritesFirst', () => {
  it('puts favorites on top and keeps the order inside both groups', () => {
    expect(favoritesFirst(ROWS).map((r) => r.id)).toEqual(['c', 'a', 'd', 'b'])
    expect(ROWS.map((r) => r.id)).toEqual(['d', 'c', 'b', 'a'])
  })

  it('treats a CV stored before favorites existed as not a favorite', () => {
    expect(cv('x', 'Old', 1).isFavorite).toBe(false)
  })
})

describe('CvLibrary favorites', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    useToastStore.setState({ toasts: [] })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('lists favorites first, newest edit first', () => {
    render(<CvLibrary rows={ROWS} initialView="table" />)
    expect(tableTitles()).toEqual(['Gamma', 'Alpha', 'Delta', 'Beta'])
    expect(star('Gamma')).toHaveAttribute('aria-pressed', 'true')
    expect(star('Delta')).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps favorites on top when another column is sorted', async () => {
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(screen.getByRole('button', { name: /^Name/ }))
    expect(tableTitles()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta'])
  })

  it('moves a CV to the top at once, saves it, and does not open the CV', async () => {
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(star('Beta'))

    expect(tableTitles()).toEqual(['Gamma', 'Beta', 'Alpha', 'Delta'])
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/resumes/b',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ isFavorite: true }) })
    )
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('keeps keyboard focus on the star after its row moves', async () => {
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(star('Beta'))
    expect(star('Beta')).toHaveFocus()
  })

  it('removes a favorite', async () => {
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(star('Gamma'))
    expect(tableTitles()).toEqual(['Alpha', 'Delta', 'Gamma', 'Beta'])
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ isFavorite: false }))
  })

  it('puts the CV back and says so when saving fails', async () => {
    fetchMock.mockResolvedValue({ ok: false })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(star('Beta'))

    await waitFor(() => expect(tableTitles()).toEqual(['Gamma', 'Alpha', 'Delta', 'Beta']))
    expect(useToastStore.getState().toasts[0].message).toBe('Could not update "Beta". Please try again.')
  })

  it('sends two quick presses in order, so the last one wins', async () => {
    let release: (v: unknown) => void = () => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    render(<CvLibrary rows={ROWS} initialView="table" />)
    await userEvent.click(star('Beta'))
    await userEvent.click(star('Beta'))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    release({ ok: true })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify({ isFavorite: false }))
    expect(star('Beta')).toHaveAttribute('aria-pressed', 'false')
  })

  it('orders the cards the same way, and keeps the star across views', async () => {
    render(<CvLibrary rows={ROWS} initialView="cards" />)
    const titles = () =>
      within(screen.getByRole('list', { name: 'CVs' })).getAllByRole('link').map((l) => l.textContent)
    expect(titles()).toEqual(['Gamma', 'Alpha', 'Delta', 'Beta'])

    await userEvent.click(star('Beta'))
    expect(titles()).toEqual(['Gamma', 'Beta', 'Alpha', 'Delta'])
    await userEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect(tableTitles()).toEqual(['Gamma', 'Beta', 'Alpha', 'Delta'])
  })
})
