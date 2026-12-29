import { describe, expect, it } from 'vitest'
import type { Activity, RealtimeEventName  } from '@tripcollab/shared'
import {
    EMPTY_ACTIVITY_STATE,
    applyActivityEvent,
    localEnvelope,
	type ActivityListState,
} from './activity_sync'


const tripId = 'trip-1'

function make(overrides: Partial<Activity> = {}): Activity {
    return {
        id: 'a-1', tripId, itineraryDayId: 'day-1', proposalId: null,
        title: 'Louvre', startTime: '09:00', endTime: null,
        location: null, description: null, version: 1,
        createdBy: { id: 'u1', username: 'alice' },
        updatedBy: { id: 'u1', username: 'alice' },
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
        ...overrides,
    }
}

const apply = (
    state: ActivityListState,
    name: RealtimeEventName,
    data: unknown,
    id = tripId,
) => applyActivityEvent(state, id, name, localEnvelope(id, data))

describe('applyActivityEvent', () => {
    it('adds a created Activity', () => {
        const r = apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: make() })
        expect(r.state.activities).toHaveLength(1)
    })

    it('is idempotent for duplicate events', () => {
        const once = apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: make() })
        const twice = apply(once.state, 'activity:created', { activity: make() })
        expect(twice.state.activities).toHaveLength(1)
        expect(twice.outcome.kind).toBe('ignored')
    })

    it('applies newer versions and ignores older/equal ones', () => {
        let s = apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: make() }).state
        s = apply(s, 'activity:updated', { activity: make({ version: 3, title: 'v3' }) }).state
        s = apply(s, 'activity:updated', { activity: make({ version: 2, title: 'v2' }) }).state
        s = apply(s, 'activity:updated', { activity: make({ version: 3, title: 'dup' }) }).state
        expect(s.activities[0].title).toBe('v3')
    })

    it('does not resurrect a deleted Activity from a late event', () => {
        let s = apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: make() }).state
        s = apply(s, 'activity:deleted', { activityId: 'a-1', reopenedProposalId: null }).state
        s = apply(s, 'activity:created', { activity: make() }).state
        expect(s.activities).toHaveLength(0)
    })

    it('treats proposal:adopted like activity:created', () => {
        const r = apply(EMPTY_ACTIVITY_STATE, 'proposal:adopted', {
            proposal: {}, activity: make({ id: 'a-2', proposalId: 'p-1' }),
        })
        expect(r.state.activities[0].id).toBe('a-2')
    })

    it('ignores another Trip and malformed payloads', () => {
        expect(apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: make() }, 'other')
            .outcome.kind).toBe('ignored')
        expect(apply(EMPTY_ACTIVITY_STATE, 'activity:created', { activity: { id: 1 } })
            .outcome.kind).toBe('ignored')
    })
})
