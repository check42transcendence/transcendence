import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { Button } from '../ui/Button'
import { t } from '../../shared/i18n/translation'
import type { usePendingInvitations } from '../../hooks/usePendingInvitations'

type PendingInvitationsSectionProps =
    ReturnType<typeof usePendingInvitations>

// Display invitations awaiting the current user's decision.
export function PendingInvitationsSection({
    invitations,
    invitationsLoading,
    invitationsError,
    pendingActions,
    decisionErrors,
    handleInvitationDecision,
    refreshInvitations,
}: PendingInvitationsSectionProps) {
    return (
        <section>
            <h2 className="text-card-title font-medium">
                {t('membership.pending.title')}
            </h2>

            {invitationsLoading && (
                <p role="status">{t('membership.pending.loading')}</p>
            )}

            {!invitationsLoading && invitationsError && (
                <p role="alert">{invitationsError}</p>
            )}

            {!invitationsLoading &&
                !invitationsError &&
                invitations.length === 0 && (
                    <EmptyState title={t('membership.pending.empty')} />
                )}

            {!invitationsLoading &&
                !invitationsError &&
                invitations.length > 0 && (
                    <ul className="mt-3 space-y-3">
                        {invitations.map((invitation) => (
                            <li key={invitation.id}>
                                <Card className="space-y-2 wrap-break-word">
                                    <h3 className="text-card-title font-medium">
                                        {invitation.trip.title}
                                    </h3>

                                    <p>{invitation.trip.destination}</p>

                                    <p className="text-muted">
                                        {invitation.trip.startDate}
                                        {' - '}
                                        {invitation.trip.endDate}
                                    </p>

                                    <p>
                                        {t('membership.pending.invitedBy')}:{' '}
                                        {invitation.invitedBy.username}
                                    </p>

                                    <div className="flex gap-3">
                                        <Button
                                            type="button"
                                            isLoading={
                                                pendingActions[
                                                invitation.id
                                                ] === 'accept'
                                            }
                                            disabled={
                                                pendingActions[
                                                invitation.id
                                                ] === 'reject'
                                            }
                                            onClick={() => {
                                                void handleInvitationDecision(
                                                    invitation.id,
                                                    'accept',
                                                )
                                            }}
                                        >
                                            {t('membership.pending.accept')}
                                        </Button>

                                        <Button
                                            type="button"
                                            variant="secondary"
                                            isLoading={
                                                pendingActions[
                                                invitation.id
                                                ] === 'reject'
                                            }
                                            disabled={
                                                pendingActions[
                                                invitation.id
                                                ] === 'accept'
                                            }
                                            onClick={() => {
                                                void handleInvitationDecision(
                                                    invitation.id,
                                                    'reject',
                                                )
                                            }}
                                        >
                                            {t('membership.pending.reject')}
                                        </Button>
                                    </div>

                                    {decisionErrors[invitation.id] && (
                                        <div className="space-y-2">
                                            <p
                                                role="alert"
                                                className="text-danger"
                                            >
                                                {decisionErrors[invitation.id]}
                                            </p>

                                            <Button
                                                type="button"
                                                variant="secondary"
                                                onClick={refreshInvitations}
                                            >
                                                {t(
                                                    'membership.pending.refresh',
                                                )}
                                            </Button>
                                        </div>
                                    )}
                                </Card>
                            </li>
                        ))}
                    </ul>
                )}
        </section>
    )
}
