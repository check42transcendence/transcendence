import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useWorkspaceContext } from '../../hooks/useWorkspaceContext'
import { deleteTrip } from '../../api/trips'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Badge } from '../../components/ui/Badge'
import { t } from '../../shared/i18n/translation'

export function TripDetailsPage() {
    const { trip } = useWorkspaceContext()
    const navigate = useNavigate()

    const [deleteOpen, setDeleteOpen] = useState(false)
    const [deleteLoading, setDeleteLoading] = useState(false)
    const [deleteError, setDeleteError] = useState('')

    const isOwner = trip.currentUserRole === 'OWNER'

    /// Return home only after the backend confirms successful deletion.
    async function handleDeleteTrip(): Promise<void> {
        if (!trip || trip.currentUserRole !== 'OWNER' || deleteLoading) {
            return
        }

        setDeleteLoading(true)
        setDeleteError('')

        try {
            await deleteTrip(trip.id)
            navigate('/home', { replace: true })
        } catch {
            setDeleteError(t('trips.workspace.delete.error'))
        } finally {
            setDeleteLoading(false)
        }
    }

    // Keep the confirmation open while deletion is in progress.
    function closeDeleteDialog(): void {
        if (deleteLoading) return

        setDeleteOpen(false)
        setDeleteError('')
    }

    return (
        <div className="space-y-8">
            <section>
                <h2 className="mb-6 text-section-title font-semibold">
                    {t('trips.workspace.nav.details')}
                </h2>

                <Card className="space-y-6">
                    <div className="flex items-start justify-between gap-4 border-b border-border pb-6">
                        <h3 className="min-w-0 wrap-anywhere text-card-title font-semibold">
                            {trip.title}
                        </h3>

                        <Badge
                            variant={isOwner ? 'success' : 'neutral'}
                            className="shrink-0"
                        >
                            {isOwner
                                ? t('trips.shared.roles.owner')
                                : t('trips.shared.roles.member')}
                        </Badge>
                    </div>

                    <dl className="grid gap-6 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                            <dt className="text-small text-muted">
                                {t('trips.shared.fields.destination')}
                            </dt>
                            <dd className="mt-1 wrap-anywhere font-medium">
                                {trip.destination}
                            </dd>
                        </div>

                        <div>
                            <dt className="text-small text-muted">
                                {t('trips.shared.fields.startDate')}
                            </dt>
                            <dd className="mt-1 font-medium">
                                {trip.startDate}
                            </dd>
                        </div>

                        <div>
                            <dt className="text-small text-muted">
                                {t('trips.shared.fields.endDate')}
                            </dt>
                            <dd className="mt-1 font-medium">
                                {trip.endDate}
                            </dd>
                        </div>

                        {trip.description && (
                            <div className="sm:col-span-2">
                                <dt className="text-small text-muted">
                                    {t('trips.workspace.details.description')}
                                </dt>
                                <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">
                                    {trip.description}
                                </dd>
                            </div>
                        )}
                    </dl>
                </Card>
            </section>

            {isOwner && (
                <section>
                    <h2 className="mb-4 text-card-title font-semibold text-danger">
                        {t('trips.workspace.details.dangerZone')}
                    </h2>

                    <div className="flex flex-col gap-4 rounded-card border border-danger/30 bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1">
                            <h3 className="font-medium">
                                {t('trips.workspace.details.deleteTitle')}
                            </h3>

                            <p className="text-small text-muted">
                                {t('trips.workspace.delete.description')}
                            </p>
                        </div>
                        <Button
                            type="button"
                            variant="danger"
                            onClick={() => setDeleteOpen(true)}
                        >
                            {t('trips.workspace.delete.action')}
                        </Button>

                        <Modal
                            open={deleteOpen}
                            onClose={closeDeleteDialog}
                            title={t('trips.workspace.delete.title')}
                            footer={
                                <>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        disabled={deleteLoading}
                                        onClick={closeDeleteDialog}
                                    >
                                        {t('common.actions.cancel')}
                                    </Button>

                                    <Button
                                        type="button"
                                        variant="danger"
                                        isLoading={deleteLoading}
                                        onClick={handleDeleteTrip}
                                    >
                                        {deleteLoading
                                            ? t(
                                                'trips.workspace.delete.pending',
                                            )
                                            : t(
                                                'trips.workspace.delete.action',
                                            )}
                                    </Button>
                                </>
                            }
                        >
                            <p>{t('trips.workspace.delete.description')}</p>

                            {deleteError && (
                                <p
                                    role="alert"
                                    className="mt-3 text-danger"
                                >
                                    {deleteError}
                                </p>
                            )}
                        </Modal>
                    </div>
                </section>
            )}
        </div>
    )
}
