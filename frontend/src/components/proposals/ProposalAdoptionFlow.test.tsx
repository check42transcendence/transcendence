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

function mockRequests() {
    let current = pending

    const fakeFetch = vi.fn(
        async (url: string, options?: RequestInit): Promise<Response> => {
            if (url === '/api/trips/trip-1/proposals' && !options?.method) {
                return json({ proposals: [current] })
            }

            if (
                url === '/api/trips/trip-1/proposals/proposal-1' &&
                !options?.method
            ) {
                return json({ proposal: current })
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
                current = {
                    ...current,
                    status: 'ACCEPTED',
                    voteSummary: {
                        ...current.voteSummary,
                        canAdopt: false,
                    },
                }

                return json(
                    {
                        proposal: current,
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
})
