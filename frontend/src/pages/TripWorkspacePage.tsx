import { useState, useEffect } from 'react'
import { useParams, Outlet } from 'react-router'
import { ApiError } from '../lib/http/api-error'
import { getTrip, getTripDays } from '../api/trips'
import type {
    TripDetail,
    ItineraryDay,
    RealtimeEventName,
    RealtimeEnvelope,
} from '@tripcollab/shared'
import { PageContainer } from '../components/layout/PageContainer'
import { t } from '../shared/i18n/translation'
import { useTripRealtime } from '../realtime'
import type { TripSubscriptionStatus } from '../realtime'
import { WorkspaceSidebar } from '../components/layout/WorkspaceSidebar'
import type { WorkspaceContext } from '../hooks/useWorkspaceContext'

// Log incoming Activity events during development.
function logRealtimeEvent(
    eventName: RealtimeEventName,
    envelope: RealtimeEnvelope<unknown>,
): void {
    if (import.meta.env.DEV) {
        console.debug('[realtime]', eventName, envelope)
    }
}

// Log subscription status changes during development.
function logRealtimeStatus(status: TripSubscriptionStatus): void {
    if (import.meta.env.DEV) {
        console.debug('[realtime] subscription', status)
    }
}

// Load and display the current trip workspace.
export function TripWorkspacePage() {
    const params = useParams()
    const tripId = params.tripId

    // Subscribe to realtime events for the current Trip.
    useTripRealtime(tripId, {
        onEvent: logRealtimeEvent,
        onStatusChange: logRealtimeStatus,
    })

    // Track trip details, loading progress, and request errors.
    const [trip, setTrip] = useState<TripDetail | null>(null)
    const [tripLoading, setTripLoading] = useState(true)
    const [tripError, setTripError] = useState('')

    // Pass fixed days to the itinerary section; activities load separately.
    const [days, setDays] = useState<ItineraryDay[]>([])

    // Refresh the itinerary after a successful Proposal adoption.
    const [activityRefreshVersion, setActivityRefreshVersion] = useState(0)
    const [proposalRefreshVersion, setProposalRefreshVersion] = useState(0)

    // Load trip details and fixed days when the route's trip ID changes.
    useEffect(() => {
        let active = true

        async function loadTrip(): Promise<void> {
            setTripLoading(true)
            setTripError('')
            setTrip(null)
            setDays([])

            try {
                if (!tripId) {
                    throw new Error('Missing trip Id')
                }

                const detailsResult = await getTrip(tripId)
                const daysResult = await getTripDays(tripId)

                if (active) {
                    setTrip(detailsResult.trip)
                    setDays(daysResult.days)
                }
            } catch (error) {
                if (!active) return

                if (
                    error instanceof ApiError &&
                    error.code === 'TRIP_NOT_FOUND'
                ) {
                    setTripError(t('trips.workspace.unavailable'))
                } else {
                    setTripError(t('trips.workspace.error'))
                }
            } finally {
                if (active) {
                    setTripLoading(false)
                }
            }
        }

        void loadTrip()

        return () => {
            active = false
        }
    }, [tripId])

    return (
        <PageContainer>
            <h1 className="sr-only">
                {t('trips.workspace.title')}
            </h1>

            <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
                <WorkspaceSidebar trip={tripLoading || tripError ? null : trip} />

                <div className="min-w-0">
                    {!tripLoading && !tripError && trip && (
                        <Outlet context={{
                            trip,
                            days,
                            activityRefreshVersion,
                            proposalRefreshVersion,
                            onAccessLost: () =>
                                setTripError(t('trips.workspace.unavailable')),
                            onProposalReopened: () =>
                                setProposalRefreshVersion((version) => version + 1),
                            onAdopted: () =>
                                setActivityRefreshVersion((version) => version + 1),
                        } satisfies WorkspaceContext}
                        />
                    )}
                </div>
            </div>

            {tripLoading && <p role="status">{t('trips.workspace.loading')}</p>}
            {!tripLoading && tripError && <p role="alert">{tripError}</p>}
        </PageContainer>
    )
}
