import { useContext } from 'react'
import { Bell } from 'lucide-react'
import { t } from '../../shared/i18n/translation'
import { PendingInvitationsSection } from '../trips/PendingInvitationsSection'
import { TripRefreshContext } from '../../contexts/TripRefreshContext'
import { usePendingInvitations } from '../../hooks/usePendingInvitations'
import { Dropdown } from '../ui/Dropdown'

export function InvitationDropdown() {
    const refreshTrips = useContext(TripRefreshContext)
    const invitationData = usePendingInvitations(() => refreshTrips?.())
    const invitationCount = invitationData.invitations.length

    return (
        <Dropdown
            label={`${t('membership.pending.title')} (${invitationCount})`}
            trigger={
                <>
                    <Bell size={20} />

                    {invitationCount > 0 && (
                        <span
                            aria-hidden="true"
                            className="absolute top-0 right-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-caption font-medium text-surface"
                        >
                            {invitationCount > 99 ? '99+' : invitationCount}
                        </span>
                    )}
                </>
            }
        >
            <PendingInvitationsSection {...invitationData} />
        </Dropdown>
    )
}
