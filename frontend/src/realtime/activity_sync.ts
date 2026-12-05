import type {
    Activity,
    RealtimeEnvelope,
    RealtimeEventName,
} from '@tripcollab/shared'

export interface ActivityListState {
    activities: Activity[]
    deletedIds: ReadonlySet<string>
}

export type ActivityOutcome =
    | { kind: 'ignored' }
    | { kind: 'upserted'; activity: Activity; previous: Activity | null }
    | { kind: 'removed'; activityId: string }

export interface ActivityApplyResult {
    state: ActivityListState
    outcome: ActivityOutcome
}

export const EMPTY_ACTIVITY_STATE: ActivityListState = {
    activities: [],
    deletedIds: new Set(),
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

// Minimal runtime check: events come from the network, never trust the shape.
function isActivity(value: unknown): value is Activity {
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.tripId === 'string' &&
        typeof value.itineraryDayId === 'string' &&
        typeof value.title === 'string' &&
        typeof value.startTime === 'string' &&
		typeof value.version === 'number' &&
        Number.isInteger(value.version) &&
		value.version >= 1 &&
        isRecord(value.createdBy) &&
        typeof value.createdBy.id === 'string' &&
        typeof value.createdBy.username === 'string' &&

        isRecord(value.updatedBy) &&
        typeof value.updatedBy.id === 'string' &&
        typeof value.updatedBy.username === 'string'
    )
}

const ignored = (state: ActivityListState): ActivityApplyResult => ({
    state,
    outcome: { kind: 'ignored' },
})

// Insert or replace, but only when the incoming version is newer.
export function upsertActivity(
    state: ActivityListState,
    activity: Activity,
): ActivityApplyResult {
    if (state.deletedIds.has(activity.id)) return ignored(state)

    const previous =
        state.activities.find((item) => item.id === activity.id) ?? null

    if (previous && activity.version <= previous.version) {
        return ignored(state)
    }

    const activities = previous
        ? state.activities.map((item) =>
              item.id === activity.id ? activity : item,
          )
        : [...state.activities, activity]

    return {
        state: { ...state, activities },
        outcome: { kind: 'upserted', activity, previous },
    }
}

// Remove by ID. Repeating the same delete changes nothing.
export function removeActivity(
    state: ActivityListState,
    activityId: string,
): ActivityApplyResult {
    if (state.deletedIds.has(activityId)) return ignored(state)

    return {
        state: {
            activities: state.activities.filter(
                (item) => item.id !== activityId,
            ),
            deletedIds: new Set([...state.deletedIds, activityId]),
        },
        outcome: { kind: 'removed', activityId },
    }
}

// A REST snapshot is authoritative; tombstones are kept on purpose.
export function applyActivitySnapshot(
    state: ActivityListState,
    activities: Activity[],
): ActivityListState {
    // A deleted Activity ID must never reappear.
    const visibleActivities = activities.filter(
        (activity) => !state.deletedIds.has(activity.id),
    )

    return {
        ...state,
        activities: visibleActivities,
    }
}

// Route one realtime event (or the result of this user's own write).
export function applyActivityEvent(
    state: ActivityListState,
    tripId: string,
    eventName: RealtimeEventName,
    envelope: RealtimeEnvelope<unknown>,
): ActivityApplyResult {
    if (envelope.tripId !== tripId || !isRecord(envelope.data)) {
        return ignored(state)
    }

    switch (eventName) {
        // proposal:adopted shares the same path as activity:created.
        case 'activity:created':
        case 'activity:updated':
        case 'proposal:adopted': {
            const { activity } = envelope.data
            return isActivity(activity) && activity.tripId === tripId
                ? upsertActivity(state, activity)
                : ignored(state)
        }

        case 'activity:deleted': {
            const { activityId } = envelope.data
            return typeof activityId === 'string'
                ? removeActivity(state, activityId)
                : ignored(state)
        }

        default:
            return ignored(state)
    }
}

// Wrap this user's own REST result so it travels the same pipeline.
export function localEnvelope<T>(
    tripId: string,
    data: T,
): RealtimeEnvelope<T> {
    return { tripId, occurredAt: new Date().toISOString(), data }
}
