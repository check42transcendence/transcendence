import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useWorkspaceContext } from '../../hooks/useWorkspaceContext'
import { deleteTrip } from '../../api/trips'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { t } from '../../shared/i18n/translation'

export function TripDetailsPage() {
    const { trip } = useWorkspaceContext()
    const navigate = useNavigate()

    const [deleteOpen, setDeleteOpen] = useState(false)
    const [deleteLoading, setDeleteLoading] = useState(false)
    const [deleteError, setDeleteError] = useState('')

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
        <Card className="mt-6 space-y-3 wrap-break-word">
            <p>
                {t('trips.shared.fields.destination')}:{' '}
                {trip.destination}
            </p>

            <p>
                {t('trips.shared.fields.startDate')}: {trip.startDate}
            </p>

            <p>
                {t('trips.shared.fields.endDate')}: {trip.endDate}
            </p>

            <p>
                {trip.currentUserRole === 'OWNER'
                    ? t('trips.shared.roles.owner')
                    : t('trips.shared.roles.member')}
            </p>
            {trip.description && (
                <p className="whitespace-pre-wrap">
                    {trip.description}
                </p>
            )}
            {trip.currentUserRole === 'OWNER' && (
                <>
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
                </>
            )}
        </Card>
    )
}
