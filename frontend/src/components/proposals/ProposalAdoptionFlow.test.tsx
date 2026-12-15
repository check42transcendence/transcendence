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
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react'

import { createTripSync } from '../../realtime/trip_sync'
import type {
    TripRealtimeController,
    TripRealtimeHandlers,
} from '../../realtime/trip_realtime'

import type { Proposal } from '@tripcollab/shared'
import { ProposalSection } from './ProposalSection'

vi.mock('../../realtime/socket', async () =>
    (
        await import('../../test-utils/fake_realtime_socket')
    ).createFakeRealtimeSocketModule(),
)

const pending: Proposal = {
    id: 'proposal-1',
    tripId: 'trip-1',
    title: 'Visit Louvre',
    description: null,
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

const oldMethods = {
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
    for (const [name, descriptor] of Object.entries(oldMethods)) {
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

function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

function mockRequests(state: { current: Proposal } = { current: pending }) {
    const fakeFetch = vi.fn(
        async (url: string, options?: RequestInit): Promise<Response> => {
            if (url === '/api/trips/trip-1/proposals' && !options?.method) {
                return json({ proposals: [state.current] })
            }

            if (
                url === '/api/trips/trip-1/proposals/proposal-1' &&
                !options?.method
            ) {
                return json({ proposal: state.current })
            }

            if (url === '/api/trips/trip-1/days' && !options?.method) {
                return json({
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
                url === '/api/trips/trip-1/proposals/proposal-1/adopt' &&
                options?.method === 'POST'
            ) {
                state.current = {
                    ...state.current,
                    status: 'ACCEPTED',
                    voteSummary: {
                        ...state.current.voteSummary,
                        canAdopt: false,
                    },
                }

                return json(
                    {
                        proposal: state.current,
                        activity: {
                            id: 'activity-1',
                            title: 'Visit Louvre',
                            proposalId: 'proposal-1',
                        },
                    },
                    201,
                )
            }

            throw new Error(`Unexpected request: ${url}`)
        },
    )

    vi.stubGlobal('fetch', fakeFetch)
    return fakeFetch
}

async function openProposal() {
    await screen.findByText('Visit Louvre')

    fireEvent.click(
        screen.getByRole('button', {
            name: 'View details',
        }),
    )

    const dialog = await screen.findByRole('dialog', {
        name: 'Proposal details',
    })

    await within(dialog).findByRole('button', {
        name: 'Vote reject',
    })

    return dialog
}

describe('Proposal Adoption feature gate', () => {
    it('hides the Adopt action by default', async () => {
        const fakeFetch = mockRequests()

        render(<ProposalSection tripId="trip-1" />)

        const dialog = await openProposal()

        expect(
            within(dialog).queryByRole('button', {
                name: 'Adopt proposal',
            }),
        ).toBeNull()

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(0)
    })

    it('updates Proposal state after mocked Adoption', async () => {
        const fakeFetch = mockRequests()

        render(<ProposalSection tripId="trip-1" adoptionEnabled />)

        const detail = await openProposal()

        fireEvent.click(
            within(detail).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        const dialog = await screen.findByRole('dialog', {
            name: 'Adopt proposal',
        })

        await within(dialog).findByRole('option', {
            name: 'Day 1 · 2027-02-04',
        })

        fireEvent.change(within(dialog).getByLabelText('Day'), {
            target: { value: 'day-1' },
        })

        fireEvent.change(within(dialog).getByLabelText('Start time'), {
            target: { value: '10:00' },
        })

        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        await waitFor(() => {
            expect(
                screen.getByText('Adopted activity: Visit Louvre'),
            ).not.toBeNull()
        })

        expect(screen.getByText('Accepted')).not.toBeNull()

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(1)
    })

    it.each(['days', 'adopt', 'refresh'] as const)(
        'clears Proposal data when access is lost during %s',
        async (stage) => {
            const fakeFetch = mockRequests()
            const onAccessLost = vi.fn()

            const denied = () =>
                json(
                    {
                        error: {
                            code: 'MEMBERSHIP_REQUIRED',
                            message: 'Access denied',
                            details: {},
                        },
                    },
                    403,
                )

            render(
                <ProposalSection
                    tripId="trip-1"
                    adoptionEnabled
                    onAccessLost={onAccessLost}
                />,
            )

            const detail = await openProposal()

            if (stage === 'days') {
                fakeFetch.mockResolvedValueOnce(denied())
            }

            fireEvent.click(
                within(detail).getByRole('button', {
                    name: 'Adopt proposal',
                }),
            )

            if (stage !== 'days') {
                const dialog = await screen.findByRole('dialog', {
                    name: 'Adopt proposal',
                })

                await within(dialog).findByRole('option', {
                    name: 'Day 1 · 2027-02-04',
                })

                fireEvent.change(within(dialog).getByLabelText('Day'), {
                    target: { value: 'day-1' },
                })

                fireEvent.change(within(dialog).getByLabelText('Start time'), {
                    target: { value: '10:00' },
                })

                if (stage === 'refresh') {
                    fakeFetch.mockResolvedValueOnce(
                        json(
                            {
                                error: {
                                    code: 'PROPOSAL_MAJORITY_LOST',
                                    message: 'Majority lost',
                                    details: {},
                                },
                            },
                            409,
                        ),
                    )
                }

                fakeFetch.mockResolvedValueOnce(denied())

                fireEvent.click(
                    within(dialog).getByRole('button', {
                        name: 'Adopt proposal',
                    }),
                )
            }

            await waitFor(() => {
                expect(onAccessLost).toHaveBeenCalledOnce()

                expect(screen.queryByText('Visit Louvre')).toBeNull()

                expect(
                    screen.queryByRole('dialog', {
                        name: 'Adopt proposal',
                    }),
                ).toBeNull()
            })
        },
    )

    it('preserves the Adoption draft when majority is lost and restored', async () => {
        let handlers: TripRealtimeHandlers | undefined

        const controller: TripRealtimeController = {
            subscribe: (_tripId, next) => {
                handlers = next

                return () => {
                    handlers = undefined
                }
            },
            getStatus: () => 'subscribed',
            reset: () => {
                handlers = undefined
            },
        }

        const sync = createTripSync(controller)
        const state = { current: pending }
        const fakeFetch = mockRequests(state)

        render(<ProposalSection tripId="trip-1" adoptionEnabled sync={sync} />)

        // Open the Adoption form.
        const detail = await openProposal()

        fireEvent.click(
            within(detail).getByRole('button', {
                name: 'Adopt proposal',
            }),
        )

        const dialog = await screen.findByRole('dialog', {
            name: 'Adopt proposal',
        })

        await within(dialog).findByRole('option', {
            name: 'Day 1 · 2027-02-04',
        })

        const dayInput = within(dialog).getByLabelText('Day')
        const titleInput = within(dialog).getByLabelText('Activity title')
        const startInput = within(dialog).getByLabelText('Start time')
        const endInput = within(dialog).getByLabelText('End time (optional)')

        const adoptButton = within(dialog).getByRole('button', {
            name: 'Adopt proposal',
        })

        // Fill a custom draft.
        fireEvent.change(dayInput, {
            target: { value: 'day-1' },
        })

        fireEvent.change(titleInput, {
            target: { value: 'Visit Louvre in the morning' },
        })

        fireEvent.change(startInput, {
            target: { value: '10:00' },
        })

        fireEvent.change(endInput, {
            target: { value: '12:00' },
        })

        await waitFor(() => {
            expect(adoptButton).toHaveProperty('disabled', false)
        })

        // Another Member changes their vote to REJECT.
        state.current = {
            ...pending,
            voteSummary: {
                ...pending.voteSummary,
                agreeCount: 1,
                rejectCount: 1,
                canAdopt: false,
            },
        }

        act(() => {
            handlers?.onEvent?.('proposal:vote-updated', {
                tripId: 'trip-1',
                occurredAt: new Date().toISOString(),
                data: {
                    proposalId: pending.id,
                    voteSummary: state.current.voteSummary,
                },
            })
        })

        // The form stays open but Adoption is disabled.
        await waitFor(() => {
            expect(adoptButton).toHaveProperty('disabled', true)
        })

        expect(
            screen.getByRole('dialog', {
                name: 'Adopt proposal',
            }),
        ).toBe(dialog)

        // The user's draft must remain unchanged.
        expect(dayInput).toHaveProperty('value', 'day-1')
        expect(titleInput).toHaveProperty(
            'value',
            'Visit Louvre in the morning',
        )
        expect(startInput).toHaveProperty('value', '10:00')
        expect(endInput).toHaveProperty('value', '12:00')

        // No Adoption request can be sent while majority is lost.
        fireEvent.click(adoptButton)

        expect(
            fakeFetch.mock.calls.filter(
                ([, options]) => options?.method === 'POST',
            ),
        ).toHaveLength(0)

        // The Member changes their vote back to AGREE.
        state.current = pending

        act(() => {
            handlers?.onEvent?.('proposal:vote-updated', {
                tripId: 'trip-1',
                occurredAt: new Date().toISOString(),
                data: {
                    proposalId: pending.id,
                    voteSummary: state.current.voteSummary,
                },
            })
        })

        // Adoption becomes available again without losing the draft.
        await waitFor(() => {
            expect(adoptButton).toHaveProperty('disabled', false)
        })

        expect(
            screen.getByRole('dialog', {
                name: 'Adopt proposal',
            }),
        ).toBe(dialog)

        expect(dayInput).toHaveProperty('value', 'day-1')
        expect(titleInput).toHaveProperty(
            'value',
            'Visit Louvre in the morning',
        )
        expect(startInput).toHaveProperty('value', '10:00')
        expect(endInput).toHaveProperty('value', '12:00')
    })
})
