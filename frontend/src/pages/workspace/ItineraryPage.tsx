import { useWorkspaceContext } from '../../hooks/useWorkspaceContext'
import { TripItinerarySection } from '../../components/trips/TripItinerarySection'

export function ItineraryPage() {
    const {
        trip,
        days,
        activityRefreshVersion,
        onAccessLost,
        onProposalReopened,
    } = useWorkspaceContext()

    return (
        <TripItinerarySection
            key={`itinerary-${trip.id}`}
            tripId={trip.id}
            days={days}
            refreshVersion={activityRefreshVersion}
            onAccessLost={onAccessLost}
            onProposalReopened={onProposalReopened}
        />
    )
}
