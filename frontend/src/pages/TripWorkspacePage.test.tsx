// @vitest-environment jsdom

import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type {
    Activity,
    MembershipRole,
    Proposal,
    TripDetail,
    ItineraryDay,
} from '@tripcollab/shared'
import { TripWorkspacePage } from './TripWorkspacePage'
import { HomePage } from './HomePage'
import { CurrentPath } from '../test-utils/CurrentPath'
import { ItineraryPage } from './workspace/ItineraryPage'
import { ProposalPage } from './workspace/ProposalPage'
import { MembersPage } from './workspace/MembersPage'
import { TripDetailsPage } from './workspace/TripDetailsPage'

vi.mock('../realtime/socket', async () => {
    const { createFakeRealtimeSocketModule } =
        await import('../test-utils/fake_realtime_socket')

    return createFakeRealtimeSocketModule()
})

// Public trip details reused by workspace tests.
const trip: TripDetail = {
    id: 'test-trip-id',
    title: 'Paris weekend',
    destination: 'Paris',
    startDate: '2026-11-03',
    endDate: '2026-11-03',
    description: null,
    currentUserRole: 'MEMBER',
    createdBy: {
        id: 'owner-id',
        username: 'trip-owner',
    },
    createdAt: '2026-11-01T12:00:00.000Z',
}

// Generated days returned by the backend.
const days: ItineraryDay[] = [
    {
        id: 'test-day-id',
        tripId: trip.id,
        dayNumber: 1,
        date: '2026-11-03',
    },
]

const tripPath = `/api/trips/${trip.id}`
const workspacePath = `/trips/${trip.id}`
const detailsPath = `${workspacePath}/details`

// Remember dialog methods so the test environment can be restored.
const originalDialogMethods = {
    showModal: Object.getOwnPropertyDescriptor(
        HTMLDialogElement.prototype,
        'showModal',
    ),
    close: Object.getOwnPropertyDescriptor(
        HTMLDialogElement.prototype,
        'close',
    ),
}

// JSDOM needs dialog opening and closing behavior for page interaction tests.
beforeAll(() => {
    Object.defineProperties(HTMLDialogElement.prototype, {
        showModal: {
            configurable: true,
            value: function (this: HTMLDialogElement) {
                this.open = true
            },
        },
        close: {
            configurable: true,
            value: function (this: HTMLDialogElement) {
                this.open = false
            },
        },
    })
})

// Restore native descriptors instead of leaving test methods installed.
afterAll(() => {
    for (const [name, descriptor] of Object.entries(originalDialogMethods)) {
        if (descriptor) {
            Object.defineProperty(HTMLDialogElement.prototype, name, descriptor)
        } else {
            Reflect.deleteProperty(HTMLDialogElement.prototype, name)
        }
    }
})

// Remove rendered components and mocked globals after each test.
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

// Create a fresh response body for each simulated request.
function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

// Match requests by URL and method so unrelated calls do not consume responses.
function mockWorkspaceRequests(
    role: MembershipRole = 'OWNER',
    deleteStatus = 204,
) {
    const fakeFetch = vi.fn(async (url: string, options?: RequestInit) => {
        if (url === tripPath && options?.method === 'DELETE') {
            if (deleteStatus === 204) {
                return new Response(null, { status: 204 })
            }

            return jsonResponse(
                {
                    error: {
                        code: 'INTERNAL_ERROR',
                        message: 'Internal server error',
                        details: {},
                    },
                },
                deleteStatus,
            )
        }

        if (url === tripPath && !options?.method) {
            return jsonResponse({ trip: { ...trip, currentUserRole: role } })
        }

        if (url === `${tripPath}/days` && !options?.method) {
            return jsonResponse({ days })
        }

        if (url === `${tripPath}/members` && !options?.method) {
            return jsonResponse({ members: [] })
        }

        if (url === `${tripPath}/activities` && !options?.method) {
            return jsonResponse({ activities: [] })
        }

        if (url === `${tripPath}/proposals` && !options?.method) {
            return jsonResponse({ proposals: [] })
        }

        if (url === '/api/invitations?status=PENDING' && !options?.method) {
            return jsonResponse({ invitations: [] })
        }
        if (url === '/api/trips' && !options?.method) {
            return jsonResponse({ trips: [] })
        }

        throw new Error(
            `Unexpected test request: ${options?.method ?? 'GET'} ${url}`,
        )
    })

    vi.stubGlobal('fetch', fakeFetch)
    return fakeFetch
}

// Enter through the real workspace route and keep Home available after deletion.
function renderWorkspace(initialPath = workspacePath) {
    return render(
        <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
                <Route
                    path="/trips/:tripId"
                    element={<TripWorkspacePage />}
                >
                    <Route index element={<ItineraryPage />} />
                    <Route path="proposals" element={<ProposalPage />} />
                    <Route path="members" element={<MembersPage />} />
                    <Route path="details" element={<TripDetailsPage />} />
                </Route>

                <Route
                    path="/home"
                    element={
                        <HomePage />
                    }
                />
            </Routes>
            <CurrentPath />
        </MemoryRouter>,
    )
}

// Open confirmation through the same button the owner uses.
async function openDeleteDialog() {
    const button = await screen.findByRole('button', { name: 'Delete trip' })
    fireEvent.click(button)
    return screen.getByRole('dialog', { name: 'Delete this trip?' })
}

// Load from the URL again after remounting, without data passed from Home.
it('loads member details and days on direct entry and remount', async () => {
    const fakeFetch = mockWorkspaceRequests('MEMBER')
    const view = renderWorkspace()

    expect(
        within(screen.getByRole('main')).getByRole('status').textContent,
    ).toBe('Loading trip...')
    await screen.findByRole('heading', { name: trip.title })

    expect(screen.getByText('Day 1')).not.toBeNull()
    expect(screen.getByText(days[0].date)).not.toBeNull()

    fireEvent.click(
        screen.getByRole('link', { name: 'Trip Details' }),
    )

    expect(await screen.findByText('Paris')).not.toBeNull()
    expect(screen.getByText('Member')).not.toBeNull()

    expect(screen.queryByRole('button', { name: 'Delete trip' })).toBeNull()

    fireEvent.click(
        screen.getByRole('link', { name: 'Proposals' }),
    )

    expect(
        await screen.findByRole('heading', { name: 'Decisions' }),
    ).not.toBeNull()

    expect(await screen.findByText('No proposals yet')).not.toBeNull()

    view.unmount()
    renderWorkspace()

    await screen.findByRole('heading', { name: trip.title })
    expect(screen.getByText('Day 1')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete trip' })).toBeNull()
    expect(fakeFetch).toHaveBeenCalledWith(tripPath, {
        credentials: 'same-origin',
    })
    expect(fakeFetch).toHaveBeenCalledWith(`${tripPath}/days`, {
        credentials: 'same-origin',
    })
})

// Do not reveal whether a trip is missing or merely inaccessible.
it('shows an unavailable message for a missing or inaccessible trip', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
            jsonResponse(
                {
                    error: {
                        code: 'TRIP_NOT_FOUND',
                        message: 'Trip not found',
                        details: {},
                    },
                },
                404,
            ),
        ),
    )

    renderWorkspace()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(
        'This trip does not exist or you do not have access.',
    )
    expect(screen.queryByRole('heading', { name: trip.title })).toBeNull()
    expect(
        screen.getByRole('link', { name: 'Back to home' }).getAttribute('href'),
    ).toBe('/home')
})

// Keep ordinary request failures distinct from missing-trip errors.
it('shows a loading error when the request fails', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(null, { status: 500 })),
    )
    renderWorkspace()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Unable to load the trip. Please try again.')
    expect(screen.queryByRole('heading', { name: trip.title })).toBeNull()
})

// Cancel confirmation without calling the delete endpoint.
it('keeps the trip when the owner cancels deletion', async () => {
    const fakeFetch = mockWorkspaceRequests()
    renderWorkspace(detailsPath)
    const dialog = await openDeleteDialog()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
        screen.getByRole('heading', {
            name: trip.title,
            level: 3,
        })).not.toBeNull()
    expect(screen.getByLabelText('Current path').textContent).toBe(
        detailsPath,
    )
    expect(fakeFetch).not.toHaveBeenCalledWith(
        tripPath,
        expect.objectContaining({ method: 'DELETE' }),
    )
})

// A successful deletion returns to the real Home page and reloads its list.
it('returns home and reloads trips after confirmed deletion', async () => {
    const fakeFetch = mockWorkspaceRequests()
    renderWorkspace(detailsPath)
    const dialog = await openDeleteDialog()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete trip' }))

    await screen.findByRole('heading', { name: 'No trips yet' })
    expect(screen.getByLabelText('Current path').textContent).toBe('/home')
    expect(fakeFetch).toHaveBeenCalledWith(tripPath, {
        method: 'DELETE',
        credentials: 'same-origin',
    })
    expect(fakeFetch).toHaveBeenCalledWith('/api/trips', {
        credentials: 'same-origin',
    })
})

// Keep the workspace and dialog available for retry when deletion fails.
it('preserves the workspace and allows retry when deletion fails', async () => {
    mockWorkspaceRequests('OWNER', 500)
    renderWorkspace(detailsPath)
    const dialog = await openDeleteDialog()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete trip' }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toBe(
        'Unable to delete the trip. Please try again.',
    )
    expect(screen.getByRole('dialog', { name: 'Delete this trip?' })).toBe(
        dialog,
    )
    expect(
        screen.getByRole('heading', {
            name: trip.title,
            level: 3,
        })).not.toBeNull()
    expect(screen.getByLabelText('Current path').textContent).toBe(
        detailsPath,
    )
    expect(
        within(dialog)
            .getByRole('button', { name: 'Delete trip' })
            .hasAttribute('disabled'),
    ).toBe(false)
    expect(
        within(dialog)
            .getByRole('button', { name: 'Cancel' })
            .hasAttribute('disabled'),
    ).toBe(false)
})
it('adopts a Proposal and refreshes the itinerary', async () => {
    const baselineFetch = mockWorkspaceRequests()

    const pending: Proposal = {
        id: 'proposal-1',
        tripId: trip.id,
        title: 'Visit Louvre',
        description: null,
        status: 'PENDING',
        createdBy: trip.createdBy,
        createdAt: '2026-11-03T10:00:00.000Z',
        voteSummary: {
            agreeCount: 2,
            rejectCount: 0,
            pendingCount: 0,
            participantCount: 2,
            requiredAgreeCount: 2,
            canAdopt: true,
        },
        currentUserDecision: 'AGREE',
    }

    const activity: Activity = {
        id: 'activity-1',
        tripId: trip.id,
        itineraryDayId: days[0].id,
        proposalId: pending.id,
        title: pending.title,
        startTime: '10:00',
        endTime: null,
        location: null,
        description: null,
        version: 1,
        createdBy: trip.createdBy,
        updatedBy: trip.createdBy,
        createdAt: '2026-11-03T10:00:00.000Z',
        updatedAt: '2026-11-03T10:00:00.000Z',
    }

    let currentProposal = pending
    let savedActivities: Activity[] = []

    const fakeFetch = vi.fn(
        async (url: string, options?: RequestInit): Promise<Response> => {
            const method = options?.method ?? 'GET'

            if (url === `${tripPath}/proposals` && method === 'GET') {
                return jsonResponse({ proposals: [currentProposal] })
            }

            if (
                url === `${tripPath}/proposals/${pending.id}` &&
                method === 'GET'
            ) {
                return jsonResponse({ proposal: currentProposal })
            }

            if (
                url === `${tripPath}/proposals/${pending.id}/adopt` &&
                method === 'POST'
            ) {
                currentProposal = {
                    ...pending,
                    status: 'ACCEPTED',
                    voteSummary: {
                        ...pending.voteSummary,
                        canAdopt: false,
                    },
                }

                savedActivities = [activity]

                return jsonResponse(
                    {
                        proposal: currentProposal,
                        activity,
                    },
                    201,
                )
            }

            if (url === `${tripPath}/activities` && method === 'GET') {
                return jsonResponse({ activities: savedActivities })
            }

            if (
                url === `${tripPath}/activities/${activity.id}` &&
                method === 'DELETE'
            ) {
                savedActivities = []
                currentProposal = pending

                return jsonResponse({
                    deletedActivityId: activity.id,
                    reopenedProposalId: pending.id,
                })
            }

            return baselineFetch(url, options)
        },
    )

    vi.stubGlobal('fetch', fakeFetch)
    renderWorkspace()

    await screen.findByRole('heading', { name: 'Day 1' })

    fireEvent.click(
        screen.getByRole('link', { name: 'Proposals' }),
    )

    await screen.findByText('Visit Louvre')

    fireEvent.click(screen.getByRole('button', { name: 'View details' }))

    const detail = await screen.findByRole('dialog', {
        name: 'Proposal details',
    })

    fireEvent.click(
        within(detail).getByRole('button', {
            name: 'Adopt proposal',
        }),
    )

    const dialog = await screen.findByRole('dialog', {
        name: 'Adopt proposal',
    })

    await within(dialog).findByRole('option', {
        name: 'Day 1 · 2026-11-03',
    })

    fireEvent.change(within(dialog).getByLabelText('Day'), {
        target: { value: days[0].id },
    })

    fireEvent.change(within(dialog).getByLabelText('Start time'), {
        target: { value: '10:00' },
    })

    fireEvent.click(
        within(dialog).getByRole('button', {
            name: 'Adopt proposal',
        }),
    )

    await screen.findByText('Adopted activity: Visit Louvre')

    await waitFor(() => {
        expect(screen.getByText('Accepted')).not.toBeNull()
    })

    fireEvent.click(
        screen.getByRole('link', { name: 'Itinerary' }),
    )

    const dayHeading = await screen.findByRole('heading', {
        name: 'Day 1',
        level: 3,
    })

    const dayItem = dayHeading.closest('li')

    if (!dayItem) {
        throw new Error('Itinerary day not found')
    }

    await within(dayItem).findByRole('heading', {
        name: 'Visit Louvre',
        level: 4,
    })

    const activityGets = fakeFetch.mock.calls.filter(
        ([url, options]) =>
            url === `${tripPath}/activities` && !options?.method,
    )

    expect(activityGets).toHaveLength(2)

    const adoptPosts = fakeFetch.mock.calls.filter(
        ([url, options]) =>
            url === `${tripPath}/proposals/${pending.id}/adopt` &&
            options?.method === 'POST',
    )

    expect(adoptPosts).toHaveLength(1)

    expect(JSON.parse(String(adoptPosts[0][1]?.body))).toEqual({
        itineraryDayId: days[0].id,
        title: pending.title,
        startTime: '10:00',
        endTime: null,
        location: null,
        description: null,
    })

    // Delete the adopted Activity through the Workspace.
    fireEvent.click(
        within(dayItem).getByRole('button', {
            name: 'Delete activity',
        }),
    )

    const deleteDialog = screen.getByRole('dialog', {
        name: 'Delete this activity?',
    })

    fireEvent.click(
        within(deleteDialog).getByRole('button', {
            name: 'Delete activity',
        }),
    )

    // Activity disappears from the itinerary.
    await waitFor(() => {
        expect(
            within(dayItem).queryByRole('heading', {
                name: pending.title,
                level: 4,
            }),
        ).toBeNull()
    })

    fireEvent.click(
        screen.getByRole('link', { name: 'Proposals' }),
    )

    // The Proposal is reloaded and becomes PENDING.
    await waitFor(() => {
        expect(screen.getByText('Pending')).not.toBeNull()
        expect(screen.queryByText('Accepted')).toBeNull()
    })

    // The stale Adoption success message disappears.
    expect(screen.queryByText('Adopted activity: Visit Louvre')).toBeNull()

    // Verify the Proposal endpoint was called again.
    const proposalGets = fakeFetch.mock.calls.filter(
        ([url, options]) => url === `${tripPath}/proposals` && !options?.method,
    )

    expect(proposalGets.length).toBeGreaterThanOrEqual(3)

    expect(fakeFetch).toHaveBeenCalledWith(
        `${tripPath}/activities/${activity.id}`,
        {
            method: 'DELETE',
            credentials: 'same-origin',
        },
    )
})
