
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adoptProposal } from './proposals'

afterEach(() => {
    vi.unstubAllGlobals()
})

function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

describe('Proposal Adoption API', () => {
    it('sends the correct POST request', async () => {
        const result = {
            proposal: {
                id: 'proposal-1',
                status: 'ACCEPTED',
            },
            activity: {
                id: 'activity-1',
                proposalId: 'proposal-1',
            },
        }

        const fakeFetch = vi.fn().mockResolvedValue(
            jsonResponse(result, 201),
        )

        vi.stubGlobal('fetch', fakeFetch)

        const input = {
            itineraryDayId: 'day-1',
            title: 'Visit Louvre',
            startTime: '10:00',
            endTime: '12:00',
            location: null,
            description: null,
        }

        await expect(
            adoptProposal('trip-1', 'proposal-1', input),
        ).resolves.toEqual(result)

        expect(fakeFetch).toHaveBeenCalledWith(
            '/api/trips/trip-1/proposals/proposal-1/adopt',
            {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(input),
            },
        )
    })

    it.each([
        [409, 'PROPOSAL_MAJORITY_LOST'],
        [409, 'PROPOSAL_ALREADY_ACCEPTED'],
        [401, 'AUTHENTICATION_REQUIRED'],
    ] as const)(
        'preserves HTTP %i error %s',
        async (status, code) => {
            vi.stubGlobal(
                'fetch',
                vi.fn().mockResolvedValue(
                    jsonResponse(
                        {
                            error: {
                                code,
                                message: 'Adoption failed',
                                details: {},
                            },
                        },
                        status,
                    ),
                ),
            )

            await expect(
                adoptProposal('trip-1', 'proposal-1', {
                    itineraryDayId: 'day-1',
                    title: 'Visit Louvre',
                    startTime: '10:00',
                }),
            ).rejects.toMatchObject({
                code,
                status,
            })
        },
    )
})
