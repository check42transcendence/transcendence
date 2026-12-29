import { useOutletContext } from 'react-router'
import type { TripDetail, ItineraryDay } from '@tripcollab/shared'

export type WorkspaceContext = {
    trip: TripDetail
    days: ItineraryDay[]
    activityRefreshVersion: number
    proposalRefreshVersion: number
    onAccessLost: () => void
    onProposalReopened: () => void
    onAdopted: () => void
}

export function useWorkspaceContext() {
    return useOutletContext<WorkspaceContext>()
}
