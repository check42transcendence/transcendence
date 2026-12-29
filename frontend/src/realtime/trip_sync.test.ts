import { describe, expect, it, vi } from 'vitest'
import type { RealtimeEnvelope, RealtimeEventName } from '@tripcollab/shared'
import type {
    TripRealtimeController,
    TripRealtimeHandlers,
    TripSubscriptionStatus,
} from './trip_realtime'
import {
    MAX_BUFFERED_EVENTS,
    createTripSync,
    type TripSyncSource,
    type TripSyncStatus,
} from './trip_sync'

const tripId = 'trip-1'

// Controller stand-in: the test plays the role of the socket layer.
function createFakeController() {
    let handlers: TripRealtimeHandlers | null = null
    const release = vi.fn()

    const controller: TripRealtimeController = {
        subscribe: (_tripId, next) => {
            handlers = next
            return release
        },
        getStatus: () => 'idle',
        reset: () => undefined,
    }

    return {
        controller,
        release,
        // What the socket layer reports after connect / ack / disconnect.
        setSubscription(status: TripSubscriptionStatus) {
            handlers?.onStatusChange?.(status)
        },
        // A committed event arriving from the server.
        push(eventName: RealtimeEventName, data: unknown = {}) {
            handlers?.onEvent?.(eventName, envelope(data))
        },
    }
}

function envelope(data: unknown): RealtimeEnvelope<unknown> {
    return { tripId, occurredAt: '2026-12-01T10:00:00.000Z', data }
}

// A REST read whose result the test releases by hand.
function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

// Let pending promise callbacks run.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function setup() {
    const fake = createFakeController()
    const reads: Array<ReturnType<typeof deferred<string>>> = []

    const source: TripSyncSource<string> = {
        fetchSnapshot: vi.fn(() => {
            const read = deferred<string>()
            reads.push(read)
            return read.promise
        }),
        applySnapshot: vi.fn(),
        applyEvent: vi.fn(),
        clear: vi.fn(),
    }

    const statuses: TripSyncStatus[] = []
    const onAccessLost = vi.fn()

    const handle = createTripSync(fake.controller).start(tripId, source, {
        onStatusChange: (status) => statuses.push(status),
        onAccessLost,
    })

    return { fake, source, reads, statuses, onAccessLost, handle }
}

describe('createTripSync', () => {
    it('loads an authoritative snapshot as soon as it starts', async () => {
        const { source, reads, statuses } = setup()

        expect(source.fetchSnapshot).toHaveBeenCalledTimes(1)
        expect(statuses).toEqual(['syncing'])

        reads[0].resolve('snapshot-1')
        await flush()

        expect(source.applySnapshot).toHaveBeenCalledWith('snapshot-1')
        // Data is loaded but the subscription is not confirmed yet.
        expect(statuses.at(-1)).toBe('connecting')
    })

    it('refetches REST state after every confirmed (re)subscription', async () => {
        const { fake, source, reads, statuses } = setup()

        reads[0].resolve('initial')
        await flush()

        // First connect: subscribed -> refetch.
        fake.setSubscription('subscribed')
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(2)
        reads[1].resolve('after-subscribe')
        await flush()
        expect(statuses.at(-1)).toBe('live')

        // Disconnect: no refetch yet, live status is dropped.
        fake.setSubscription('idle')
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(2)
        expect(statuses.at(-1)).toBe('connecting')

        // Reconnect + resubscribe: contract section 11 requires a REST resync.
        fake.setSubscription('subscribed')
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(3)
        reads[2].resolve('after-reconnect')
        await flush()

        expect(source.applySnapshot).toHaveBeenLastCalledWith('after-reconnect')
        expect(statuses.at(-1)).toBe('live')
    })

    it('holds events that arrive during a refetch and replays them after the snapshot', async () => {
        const { fake, source, reads } = setup()

        fake.push('activity:updated', { activity: { id: 'a-1', version: 2 } })

        // Buffered, not applied on top of an unknown state.
        expect(source.applyEvent).not.toHaveBeenCalled()

        reads[0].resolve('snapshot')
        await flush()

        expect(source.applyEvent).toHaveBeenCalledTimes(1)

        const snapshotOrder = vi.mocked(source.applySnapshot).mock
            .invocationCallOrder[0]
        const eventOrder = vi.mocked(source.applyEvent).mock
            .invocationCallOrder[0]
        expect(snapshotOrder).toBeLessThan(eventOrder)
    })

    it('applies events immediately once synced', async () => {
        const { fake, source, reads } = setup()

        reads[0].resolve('snapshot')
        await flush()

        fake.push('activity:created')
        expect(source.applyEvent).toHaveBeenCalledTimes(1)
    })

    it('never lets an older snapshot overwrite a newer one', async () => {
        const { fake, source, reads } = setup()

        // Sync #1 is still loading when the subscription triggers sync #2.
        fake.setSubscription('subscribed')
        expect(reads).toHaveLength(2)

        reads[1].resolve('newer')
        await flush()
        reads[0].resolve('older, finished late')
        await flush()

        expect(source.applySnapshot).toHaveBeenCalledTimes(1)
        expect(source.applySnapshot).toHaveBeenCalledWith('newer')
    })

    it('refetches again when too many events were buffered', async () => {
        const { fake, source, reads } = setup()

        for (let i = 0; i <= MAX_BUFFERED_EVENTS; i += 1) {
            fake.push('activity:updated')
        }

        reads[0].resolve('snapshot')
        await flush()

        expect(source.applyEvent).toHaveBeenCalledTimes(MAX_BUFFERED_EVENTS)
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(2)

        reads[1].resolve('complete')
        await flush()
    })

    it('refetches when the server refuses the subscription, and reports live updates as unavailable', async () => {
        const { fake, source, reads, statuses } = setup()

        reads[0].resolve('snapshot')
        await flush()

        fake.setSubscription('failed')
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(2)

        reads[1].resolve('still readable')
        await flush()

        expect(statuses.at(-1)).toBe('unavailable')
    })

    it('drops protected data and ignores later events when REST says access is gone', async () => {
        const { fake, source, reads, statuses, onAccessLost, handle } = setup()

        reads[0].resolve('snapshot')
        await flush()

        fake.setSubscription('subscribed')
        reads[1].reject({ status: 403, code: 'MEMBERSHIP_REQUIRED' })
        await flush()

        expect(source.clear).toHaveBeenCalledTimes(1)
        expect(onAccessLost).toHaveBeenCalledWith('no-access')
        expect(statuses.at(-1)).toBe('access-lost')
        expect(fake.release).toHaveBeenCalled()

        fake.push('activity:created')
        handle.resync()
        expect(source.applyEvent).not.toHaveBeenCalled()
        expect(source.fetchSnapshot).toHaveBeenCalledTimes(2)
    })

    it('reports an ordinary failure as error without clearing data', async () => {
        const { source, reads, statuses, onAccessLost } = setup()

        reads[0].reject({ status: 500, code: 'INTERNAL_SERVER_ERROR' })
        await flush()

        expect(statuses.at(-1)).toBe('error')
        expect(source.clear).not.toHaveBeenCalled()
        expect(onAccessLost).not.toHaveBeenCalled()
    })

    it('stops applying anything after stop()', async () => {
        const { fake, source, reads, handle } = setup()

        handle.stop()
        reads[0].resolve('too late')
        await flush()
        fake.push('activity:created')

        expect(source.applySnapshot).not.toHaveBeenCalled()
        expect(source.applyEvent).not.toHaveBeenCalled()
        expect(fake.release).toHaveBeenCalled()
    })
})
