import { useWorkspaceContext } from '../../hooks/useWorkspaceContext'
import { ProposalSection } from '../../components/proposals/ProposalSection'

export function ProposalPage() {
    const {
        trip,
        proposalRefreshVersion,
        onAdopted,
        onAccessLost,
    } = useWorkspaceContext()

    return (
        <ProposalSection
            key={trip.id}
            tripId={trip.id}
            adoptionEnabled
            refreshVersion={proposalRefreshVersion}
            onAdopted={onAdopted}
            onAccessLost={onAccessLost}
        />
    )
}
