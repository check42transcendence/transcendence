// @vitest-environment jsdom

import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from '@testing-library/react'
import type { Activity, ItineraryDay } from '@tripcollab/shared'
import { TripItinerarySection } from './TripItinerarySection'
import { localEnvelope } from '../../realtime/activity_sync'
import { createFakeTripSync } from '../../test-utils/fake_trip_sync'

vi.mock('../../realtime/socket', async () =>
    (await import('../../test-utils/fake_realtime_socket'))
        .createFakeRealtimeSocketModule(),
)

const tripId = 'test-trip-id'
const activitiesPath = `/api/trips/${tripId}/activities`

const days: ItineraryDay[] = [
    { id: 'day-1', tripId, dayNumber: 1, date: '2026-11-05' },
    { id: 'day-2', tripId, dayNumber: 2, date: '2026-11-06' },
    { id: 'day-3', tripId, dayNumber: 3, date: '2026-11-07' },
]

function makeActivity(overrides: Partial<Activity> = {}): Activity {
    return {
        id: 'activity-1',
        tripId,
        itineraryDayId: days[0].id,
        proposalId: null,
        title: 'Museum visit',
        startTime: '09:30',
        endTime: '11:00',
        location: 'Museum',
        description: 'Meet at the entrance.',
        version: 7,
        createdBy: { id: 'creator-id', username: 'yihe' },
        updatedBy: { id: 'editor-id', username: 'weiyang' },
        createdAt: '2026-11-05T08:00:00.000Z',
        updatedAt: '2026-11-05T09:00:00.000Z',
        ...overrides,
    }
}

// JSDOM has no <dialog> methods; install the same substitutes as the REST test.
const originalDialog = {
    showModal: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'),
    close: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close'),
}

beforeAll(() => {
    Object.defineProperties(HTMLDialogElement.prototype, {
        showModal: {
            configurable: true,
            value: function (this: HTMLDialogElement) { this.open = true },
        },
        close: {
            configurable: true,
            value: function (this: HTMLDialogElement) { this.open = false },
        },
    })
})

afterAll(() => {
    for (const [name, descriptor] of Object.entries(originalDialog)) {
        if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor)
        else Reflect.deleteProperty(HTMLDialogElement.prototype, name)
    }
})

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

function stubFetch(activities: Activity[], onCreate?: () => Response): void {
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
        const method = options?.method ?? 'GET'
        if (url === activitiesPath && method === 'GET') return jsonResponse({ activities })
        if (url === activitiesPath && method === 'POST' && onCreate) return onCreate()
        throw new Error(`Unexpected test request: ${method} ${url}`)
    }))
}

function getDay(dayNumber: number): HTMLElement {
    const day = screen
        .getByRole('heading', { name: `Day ${dayNumber}`, level: 3 })
        .closest('li')
    if (!day) throw new Error(`Day ${dayNumber} was not rendered`)
    return day
}

// Activity titles are the only level-4 headings inside a day.
function titles(dayNumber: number): (string | null)[] {
    return within(getDay(dayNumber))
        .queryAllByRole('heading', { level: 4 })
        .map((heading) => heading.textContent)
}

async function renderLoaded(
    activities: Activity[] = [],
    props: { onAccessLost?: () => void } = {},
) {
    stubFetch(activities)
    const fake = createFakeTripSync()
    render(<TripItinerarySection tripId={tripId} days={days} sync={fake.sync} {...props} />)
    // Day 3 never holds activities here, so its empty state means "loaded".
    await within(getDay(3)).findByRole('heading', { name: 'No activities yet.' })
    return fake
}

function emit(
    fake: ReturnType<typeof createFakeTripSync>,
    name: Parameters<ReturnType<typeof createFakeTripSync>['emit']>[0],
    data: unknown,
): void {
    act(() => fake.emit(name, localEnvelope(tripId, data)))
}

it('shows an Activity created by another user without a refresh', async () => {
    const fake = await renderLoaded()
    emit(fake, 'activity:created', {
        activity: makeActivity({ id: 'remote-1', title: 'Remote walk', version: 1 }),
    })
    expect(titles(1)).toEqual(['Remote walk'])
})

it('ignores a duplicated event', async () => {
    const fake = await renderLoaded()
    const data = { activity: makeActivity({ id: 'remote-1', version: 1 }) }
    emit(fake, 'activity:created', data)
    emit(fake, 'activity:created', data)
    expect(titles(1)).toHaveLength(1)
})

it('applies newer versions and ignores older or equal ones', async () => {
    const fake = await renderLoaded([makeActivity({ id: 'a-1', version: 7 })])
    await screen.findByRole('heading', { name: 'Museum visit', level: 4 })

    emit(fake, 'activity:updated', { activity: makeActivity({ id: 'a-1', version: 8, title: 'Louvre' }) })
    expect(titles(1)).toEqual(['Louvre'])

    emit(fake, 'activity:updated', { activity: makeActivity({ id: 'a-1', version: 6, title: 'Old' }) })
    emit(fake, 'activity:updated', { activity: makeActivity({ id: 'a-1', version: 8, title: 'Dup' }) })
    expect(titles(1)).toEqual(['Louvre'])
})

it('removes a deleted Activity and does not resurrect it', async () => {
    const fake = await renderLoaded([makeActivity({ id: 'a-1' })])
    await screen.findByRole('heading', { name: 'Museum visit', level: 4 })

    emit(fake, 'activity:deleted', { activityId: 'a-1', reopenedProposalId: null })
    expect(titles(1)).toEqual([])

    emit(fake, 'activity:created', { activity: makeActivity({ id: 'a-1' }) })
    expect(titles(1)).toEqual([])
})

it('keeps the draft when someone else updates the Activity being edited', async () => {
    const fake = await renderLoaded([makeActivity({ id: 'a-1', version: 7 })])
    await screen.findByRole('heading', { name: 'Museum visit', level: 4 })

    fireEvent.click(within(getDay(1)).getByRole('button', { name: 'Edit activity' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit activity' })
    const titleInput = within(dialog).getByLabelText('Activity title') as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'My draft' } })

    emit(fake, 'activity:updated', {
        activity: makeActivity({ id: 'a-1', version: 8, title: 'Remote title' }),
    })

    expect(titleInput.value).toBe('My draft')                              // draft untouched
    expect(within(dialog).getByText(/updated by someone else/)).not.toBeNull()
    expect(screen.getAllByText('Remote title').length).toBeGreaterThan(0)   // latest shown for review
    expect(
        (within(dialog).getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true)
})

it('blocks saving when the Activity being edited is deleted elsewhere', async () => {
    const fake = await renderLoaded([makeActivity({ id: 'a-1' })])
    await screen.findByRole('heading', { name: 'Museum visit', level: 4 })

    fireEvent.click(within(getDay(1)).getByRole('button', { name: 'Edit activity' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit activity' })

    emit(fake, 'activity:deleted', { activityId: 'a-1', reopenedProposalId: null })

    expect(within(dialog).getByText(/deleted by someone else/)).not.toBeNull()
    expect(
        (within(dialog).getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true)
})

it('does not duplicate our own created Activity when its socket echo arrives', async () => {
    const created = makeActivity({ id: 'new-1', title: 'Gallery visit', version: 1 })
    stubFetch([], () => jsonResponse({ activity: created }, 201))
    const fake = createFakeTripSync()
    render(<TripItinerarySection tripId={tripId} days={days} sync={fake.sync} />)
    await within(getDay(1)).findByRole('heading', { name: 'No activities yet.' })

    fireEvent.click(within(getDay(1)).getByRole('button', { name: 'Add activity' }))
    const dialog = screen.getByRole('dialog', { name: 'Add activity' })
    fireEvent.change(within(dialog).getByLabelText('Activity title'), { target: { value: 'Gallery visit' } })
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '09:30' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add activity' }))

    await within(getDay(1)).findByRole('heading', { name: 'Gallery visit', level: 4 })

    emit(fake, 'activity:created', { activity: created })   // echo of our own write
    expect(titles(1)).toEqual(['Gallery visit'])
})

it('clears protected data and notifies the page when access is lost', async () => {
    const onAccessLost = vi.fn()
    const fake = await renderLoaded([makeActivity()], { onAccessLost })
    await screen.findByRole('heading', { name: 'Museum visit', level: 4 })

    act(() => fake.loseAccess())

    expect(onAccessLost).toHaveBeenCalledOnce()
    expect(titles(1)).toEqual([])
})