import { useWorkspaceContext } from '../../hooks/useWorkspaceContext'
import { TripMembersSection } from '../../components/trips/TripMembersSection'

export function MembersPage() {
    const { trip } = useWorkspaceContext()

    return (
        <TripMembersSection
            tripId={trip.id}
            currentUserRole={trip.currentUserRole}
        />
    )
}
