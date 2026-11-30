// @vitest-environment jsdom

import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react'

import type { Activity, Proposal } from '@tripcollab/shared'
import { AdoptionDialog } from './AdoptionDialog'

const proposal: Proposal = {
    id: 'proposal-1',
    tripId: 'trip-1',
    title: 'Visit Louvre',
    description: 'Tuesday afternoon',
    status: 'PENDING',
    createdBy: {
        id: 'user-1',
        username: 'alice',
    },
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
    tripId: 'trip-1',
    itineraryDayId: 'day-1',
    proposalId: 'proposal-1',
    title: 'Visit Louvre',
    startTime: '10:00',
    endTime: '12:00',
    location: null,
    description: 'Tuesday afternoon',
    version: 1,
    createdBy: proposal.createdBy,
    updatedBy: proposal.createdBy,
    createdAt: '2026-11-03T11:00:00.000Z',
    updatedAt: '2026-11-03T11:00:00.000Z',
}

// jsdom needs native dialog methods to be simulated.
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

afterAll(() => {
    for (const [name, descriptor] of Object.entries(originalDialogMethods)) {
        if (descriptor) {
            Object.defineProperty(HTMLDialogElement.prototype, name, descriptor)
        } else {
            Reflect.deleteProperty(HTMLDialogElement.prototype, name)
        }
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

function mockRequests(errorCode = '', errorStatus = 409) {
    const accepted: Proposal = {
        ...proposal,
        status: 'ACCEPTED',
        voteSummary: {
            ...proposal.voteSummary,
            canAdopt: false,
        },
    }

    const fakeFetch = vi.fn(async (url: string, options?: RequestInit) => {
        if (url === '/api/trips/trip-1/days') {
            return jsonResponse({
                days: [
                    {
                        id: 'day-1',
                        tripId: 'trip-1',
                        dayNumber: 1,
                        date: '2027-02-04',
                    },
                ],
            })
        }

        if (
            url === '/api/trips/trip-1/proposals/proposal-1' &&
            !options?.method
        ) {
            const refreshed: Proposal =
                errorCode === 'PROPOSAL_ALREADY_ACCEPTED'
                    ? accepted
                    : {
                          ...proposal,
                          voteSummary: {
                              ...proposal.voteSummary,
                              agreeCount: 1,
                              rejectCount: 1,
                              canAdopt: false,
                          },
                      }

            return jsonResponse({ proposal: refreshed })
        }

        if (
            url === '/api/trips/trip-1/proposals/proposal-1/adopt' &&
            options?.method === 'POST'
        ) {
            if (errorCode) {
                return jsonResponse(
                    {
                        error: {
                            code: errorCode,
                            message: 'Adoption failed',
                            details: {},
                        },
                    },
                    errorStatus,
                )
            }

            return jsonResponse(
                {
                    proposal: accepted,
                    activity,
                },
                201,
            )
        }

        throw new Error(`Unexpected request: ${url}`)
    })

    vi.stubGlobal('fetch', fakeFetch)
    return fakeFetch
}

async function readyDialog() {
    const dialog = await screen.findByRole('dialog', {
        name: 'Adopt proposal',
    })

    await within(dialog).findByRole('option', {
        name: 'Day 1 · 2027-02-04',
    })

    return dialog
}

function fillValidDraft(dialog: HTMLElement): void {
    fireEvent.change(within(dialog).getByLabelText('Day'), {
        target: { value: 'day-1' },
    })

    fireEvent.change(within(dialog).getByLabelText('Start time'), {
        target: { value: '10:00' },
    })

    fireEvent.change(within(dialog).getByLabelText('End time (optional)'), {
        target: { value: '12:00' },
    })
}

describe('AdoptionDialog', () => {
    it('does not fetch Days while closed', () => {
        const fakeFetch = mockRequests()

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={null}
                onClose={vi.fn()}
                onAdopted={vi.fn()}
                onProposalUpdated={vi.fn()}
            />,
        )

        expect(fakeFetch).not.toHaveBeenCalled()
        expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('retries loading Days without closing the dialog', async () => {
        const successFetch = mockRequests()
        let attempts = 0

        const fakeFetch = vi.fn(
            async (url: string, options?: RequestInit): Promise<Response> => {
                if (url === '/api/trips/trip-1/days') {
                    attempts += 1

                    if (attempts === 1) {
                        return jsonResponse(
                            {
                                error: {
                                    code: 'INTERNAL_ERROR',
                                    message: 'Temporary failure',
                                    details: {},
                                },
                            },
                            500,
                        )
                    }
                }

                return successFetch(url, options)
            },
        )

        vi.stubGlobal('fetch', fakeFetch)

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={proposal}
                onClose={vi.fn()}
                onAdopted={vi.fn()}
                onProposalUpdated={vi.fn()}
            />,
        )

        const dialog = await screen.findByRole('dialog', {
            name: 'Adopt proposal',
        })

        expect(
            await within(dialog).findByText('Unable to load itinerary days.'),
        ).not.toBeNull()

        fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }))

        expect(
            await within(dialog).findByRole('option', {
                name: 'Day 1 · 2027-02-04',
            }),
        ).not.toBeNull()

        expect(attempts).toBe(2)
        expect(within(dialog).getByLabelText('Activity title')).toHaveProperty(
            'value',
            'Visit Louvre',
        )
    })

    it.each([
        ['PROPOSAL_MAJORITY_LOST', 'PENDING'],
        ['PROPOSAL_ALREADY_ACCEPTED', 'ACCEPTED'],
    ] as const)(
        'fetches the latest Proposal after %s',
        async (code, expectedStatus) => {
            const fakeFetch = mockRequests(code)
            const onProposalUpdated = vi.fn()

            render(
                <AdoptionDialog
                    tripId="trip-1"
                    proposal={proposal}
                    onClose={vi.fn()}
                    onAdopted={vi.fn()}
                    onProposalUpdated={onProposalUpdated}
                />,
            )

            const dialog = await readyDialog()
            fillValidDraft(dialog)

            fireEvent.click(
                within(dialog).getByRole('button', {
                    name: 'Adopt proposal',
                }),
            )

            await waitFor(() => {
                expect(onProposalUpdated).toHaveBeenCalledWith(
                    expect.objectContaining({
                        status: expectedStatus,
                        voteSummary: expect.objectContaining({
                            canAdopt: false,
                        }),
                    }),
                )
            })

            expect(
                fakeFetch.mock.calls.some(
                    ([url, options]) =>
                        url === '/api/trips/trip-1/proposals/proposal-1' &&
                        !options?.method,
                ),
            ).toBe(true)

            expect(within(dialog).getByLabelText('Start time')).toHaveProperty(
                'value',
                '10:00',
            )
        },
    )

    it('rejects an invalid Day or time range', async () => {
        const fakeFetch = mockRequests()

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={proposal}
                onClose={vi.fn()}
                onAdopted={vi.fn()}
                onProposalUpdated={vi.fn()}
            />,
        )

        const dialog = await readyDialog()

        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        expect((await within(dialog).findByRole('alert')).textContent).toBe(
            'Select an itinerary day.',
        )

        fillValidDraft(dialog)

        fireEvent.change(within(dialog).getByLabelText('End time (optional)'), {
            target: { value: '09:00' },
        })

        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        expect(within(dialog).getByRole('alert').textContent).toBe(
            'End time must not be earlier than start time.',
        )

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(0)
    })

    it('submits a normalized draft and returns both records', async () => {
        const fakeFetch = mockRequests()
        const onAdopted = vi.fn()

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={proposal}
                onClose={vi.fn()}
                onAdopted={onAdopted}
                onProposalUpdated={vi.fn()}
            />,
        )

        const dialog = await readyDialog()
        fillValidDraft(dialog)

        fireEvent.change(within(dialog).getByLabelText('Activity title'), {
            target: { value: '  Visit Louvre  ' },
        })

        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        await waitFor(() => {
            expect(onAdopted).toHaveBeenCalledOnce()
        })

        expect(onAdopted).toHaveBeenCalledWith(
            expect.objectContaining({
                proposal: expect.objectContaining({
                    status: 'ACCEPTED',
                }),
                activity: expect.objectContaining({
                    id: 'activity-1',
                }),
            }),
        )

        const adoptCall = fakeFetch.mock.calls.find(
            ([, options]) => options?.method === 'POST',
        )

        expect(JSON.parse(String(adoptCall?.[1]?.body))).toEqual({
            itineraryDayId: 'day-1',
            title: 'Visit Louvre',
            startTime: '10:00',
            endTime: '12:00',
            location: null,
            description: 'Tuesday afternoon',
        })
    })

    it.each([
        [
            'PROPOSAL_MAJORITY_LOST',
            'The required majority has changed. Refresh the proposal before retrying.',
            409,
        ],
        [
            'PROPOSAL_ALREADY_ACCEPTED',
            'This proposal has already been adopted.',
            409,
        ],
        [
            'VALIDATION_ERROR',
            'Check the activity details and itinerary day.',
            400,
        ],
        ['AUTHENTICATION_REQUIRED', 'Please sign in again.', 401],
        [
            'INTERNAL_ERROR',
            'Unable to adopt this proposal. Please try again.',
            500,
        ],
        [
            'ACTIVITY_DAY_INVALID',
            'Check the activity details and itinerary day.',
            400,
        ],
        [
            'MEMBERSHIP_REQUIRED',
            'You no longer have access to this trip.',
            403
        ],
    ] as const)(
        'preserves the draft after %s',
        async (code, message, status) => {
            mockRequests(code, status)

            render(
                <AdoptionDialog
                    tripId="trip-1"
                    proposal={proposal}
                    onClose={vi.fn()}
                    onAdopted={vi.fn()}
                    onProposalUpdated={vi.fn()}
                />,
            )

            const dialog = await readyDialog()
            fillValidDraft(dialog)

            fireEvent.click(
                within(dialog).getByRole('button', {
                    name: 'Adopt proposal',
                }),
            )

            expect((await within(dialog).findByRole('alert')).textContent).toBe(
                message,
            )

            expect(within(dialog).getByLabelText('Start time')).toHaveProperty(
                'value',
                '10:00',
            )
        },
    )

    it('disables submission without majority', async () => {
        const fakeFetch = mockRequests()

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={{
                    ...proposal,
                    voteSummary: {
                        ...proposal.voteSummary,
                        canAdopt: false,
                    },
                }}
                onClose={vi.fn()}
                onAdopted={vi.fn()}
                onProposalUpdated={vi.fn()}
            />,
        )

        const dialog = await readyDialog()

        expect(
            within(dialog)
                .getByRole('button', {
                    name: 'Adopt proposal',
                })
                .hasAttribute('disabled'),
        ).toBe(true)

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(0)
    })

    it.each([
        ['AUTHENTICATION_REQUIRED', 401],
        ['MEMBERSHIP_REQUIRED', 403],
        ['ACCESS_DENIED', 403],
        ['TRIP_NOT_FOUND', 404],
        ['PROPOSAL_NOT_FOUND', 404],
    ] as const)('blocks another Adoption after %s', async (code, status) => {
        const fakeFetch = mockRequests(code, status)

        render(
            <AdoptionDialog
                tripId="trip-1"
                proposal={proposal}
                onClose={vi.fn()}
                onAdopted={vi.fn()}
                onProposalUpdated={vi.fn()}
            />,
        )

        const dialog = await readyDialog()
        fillValidDraft(dialog)

        const adoptButton = within(dialog).getByRole('button', {
            name: 'Adopt proposal',
        })

        fireEvent.click(adoptButton)

        await within(dialog).findByRole('alert')

        await waitFor(() => {
            expect(adoptButton).toHaveProperty('disabled', true)
        })

        expect(within(dialog).getByLabelText('Start time')).toHaveProperty(
            'value',
            '10:00',
        )

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(1)
    })
})
