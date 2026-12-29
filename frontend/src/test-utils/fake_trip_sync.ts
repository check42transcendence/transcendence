import { vi } from 'vitest'
import type { RealtimeEnvelope, RealtimeEventName } from '@tripcollab/shared'
import type {
    TripSync,
    TripSyncListeners,
    TripSyncSource,
} from '../realtime/trip_sync'

// Controllable stand-in for the sync coordinator.
export function createFakeTripSync() {
    let source: TripSyncSource<unknown> | null = null
    let listeners: TripSyncListeners | undefined

    async function load(): Promise<void> {
        if (!source) return
        source.applySnapshot(await source.fetchSnapshot())
        listeners?.onStatusChange?.('live')
    }

    const reportError = vi.fn()

    const sync: TripSync = {
        start(_tripId, nextSource, nextListeners) {
            source = nextSource as unknown as TripSyncSource<unknown>
            listeners = nextListeners
            void load()

            return {
                getStatus: () => 'live',
                resync: () => void load(),
                // Own REST results use the same path as socket events.
                submit: (eventName, envelope) =>
                    source?.applyEvent(eventName, envelope),
                reportError,
                stop: () => {
                    source = null
                },
            }
        },
    }

    return {
        sync,
        reportError,
        emit(eventName: RealtimeEventName, envelope: RealtimeEnvelope<unknown>) {
            source?.applyEvent(eventName, envelope)
        },
        loseAccess() {
            source?.clear()
            listeners?.onAccessLost?.('no-access')
        },
    }
}