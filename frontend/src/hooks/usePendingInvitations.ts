import { useEffect, useState } from 'react'
import type { PendingInvitation } from '@tripcollab/shared'
import {
    getPendingInvitations,
    acceptInvitation,
    rejectInvitation,
} from '../api/membership'
import { ApiError } from '../lib/http/api-error'
import { t } from '../shared/i18n/translation'

export function usePendingInvitations(onAccepted: () => void) {
    // Track pending invitations, loading progress, and request errors.
    const [invitations, setInvitations] = useState<PendingInvitation[]>([])
    const [invitationsLoading, setInvitationsLoading] = useState(true)
    const [invitationsError, setInvitationsError] = useState('')

    // Reload invitations after acceptance or a manual refresh.
    const [invitationsRefreshVersion, setInvitationsRefreshVersion] =
        useState(0)

    // Track each invitation's pending action and error independently.
    const [pendingActions, setPendingActions] = useState<
        Record<string, 'accept' | 'reject' | undefined>
    >({})
    const [decisionErrors, setDecisionErrors] = useState<
        Record<string, string | undefined>
    >({})

    // Reload invitations when requested and ignore outdated results.
    useEffect(() => {
        let active = true

        async function loadInvitation(): Promise<void> {
            setInvitationsLoading(true)
            setInvitationsError('')

            try {
                const invitationsResult = await getPendingInvitations()

                if (active) {
                    setInvitations(invitationsResult.invitations)
                }
            } catch {
                if (active) {
                    setInvitationsError(t('membership.pending.error'))
                }
            } finally {
                if (active) {
                    setInvitationsLoading(false)
                }
            }
        }

        void loadInvitation()

        return () => {
            active = false
        }
    }, [invitationsRefreshVersion])

    // Resolve one invitation and preserve it when the request fails.
    async function handleInvitationDecision(
        invitationId: string,
        action: 'accept' | 'reject',
    ): Promise<void> {
        if (pendingActions[invitationId]) return

        // Update this invitation without clearing other pending actions.
        setPendingActions((previous) => ({
            ...previous,
            [invitationId]: action,
        }))
        setDecisionErrors((previous) => ({
            ...previous,
            [invitationId]: undefined,
        }))

        try {
            if (action === 'accept') {
                await acceptInvitation(invitationId)
            } else {
                await rejectInvitation(invitationId)
            }

            // Remove the invitation only after the backend confirms success.
            setInvitations((previous) =>
                previous.filter((invitation) => invitation.id !== invitationId),
            )

            // Refresh both lists because acceptance creates a membership.
            if (action === 'accept') {
                onAccepted()
                setInvitationsRefreshVersion((previous) => previous + 1)
            }
        } catch (error) {
            // Explain stale invitations separately from temporary failures.
            const unavailable =
                error instanceof ApiError &&
                (error.code === 'INVITATION_NOT_FOUND' ||
                    error.code === 'INVITATION_NOT_PENDING')

            setDecisionErrors((previous) => ({
                ...previous,
                [invitationId]: unavailable
                    ? t('membership.pending.unavailable')
                    : t('membership.pending.decisionError'),
            }))
        } finally {
            setPendingActions((previous) => ({
                ...previous,
                [invitationId]: undefined,
            }))
        }
    }

    function refreshInvitations() {
        setInvitationsRefreshVersion((previous) => previous + 1)
    }

    return {
        invitations,
        invitationsLoading,
        invitationsError,
        pendingActions,
        decisionErrors,
        handleInvitationDecision,
        refreshInvitations,
    }
}
