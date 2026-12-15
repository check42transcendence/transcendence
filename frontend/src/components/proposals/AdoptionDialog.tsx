import { useEffect, useId, useState, type SubmitEvent } from 'react'
import type {
    AdoptProposalRequest,
    AdoptProposalResult,
    ItineraryDay,
    Proposal,
} from '@tripcollab/shared'

import { adoptProposal, getProposal } from '../../api/proposals'
import { getTripDays } from '../../api/trips'
import { ApiError } from '../../lib/http/api-error'
import { t } from '../../shared/i18n/translation'

import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { Textarea } from '../ui/Textarea'

type AdoptionDialogProps = {
    tripId: string
    proposal: Proposal | null
    onClose: () => void
    onAdopted: (result: AdoptProposalResult) => void
    onProposalUpdated: (proposal: Proposal) => void
    onRequestError?: (error: unknown) => void
}

const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/

// Validate the draft before sending a request.
function validateDraft(
    input: AdoptProposalRequest,
    days: ItineraryDay[],
): string {
    if (!days.some((day) => day.id === input.itineraryDayId)) {
        return t('proposals.adopt.dayRequired')
    }
    if (!input.title.trim() || !input.startTime) {
        return t('proposals.adopt.required')
    }
    if (input.title.trim().length > 160) {
        return t('proposals.adopt.titleTooLong')
    }
    if ((input.location?.trim().length ?? 0) > 255) {
        return t('proposals.adopt.locationTooLong')
    }
    if (
        !LOCAL_TIME.test(input.startTime) ||
        (input.endTime && !LOCAL_TIME.test(input.endTime))
    ) {
        return t('proposals.adopt.invalidTime')
    }
    if (input.endTime && input.endTime < input.startTime) {
        return t('proposals.adopt.timeRange')
    }
    return ''
}

// Map backend error codes to readable messages.
function adoptionError(error: unknown): string {
    if (!(error instanceof ApiError)) {
        return t('proposals.adopt.error')
    }

    switch (error.code) {
        case 'PROPOSAL_MAJORITY_LOST':
            return t('proposals.adopt.majorityLost')
        case 'PROPOSAL_ALREADY_ACCEPTED':
            return t('proposals.adopt.alreadyAccepted')
        case 'VALIDATION_ERROR':
        case 'ACTIVITY_DAY_INVALID':
            return t('proposals.adopt.invalid')
        case 'AUTHENTICATION_REQUIRED':
            return t('proposals.adopt.session')
        case 'TRIP_NOT_FOUND':
        case 'MEMBERSHIP_REQUIRED':
        case 'ACCESS_DENIED':
            return t('proposals.adopt.permission')
        case 'PROPOSAL_NOT_FOUND':
            return t('proposals.adopt.unavailable')
        default:
            return t('proposals.adopt.error')
    }
}

export function AdoptionDialog({
    tripId,
    proposal,
    onClose,
    onAdopted,
    onProposalUpdated,
    onRequestError,
}: AdoptionDialogProps) {
    const formId = useId()

    // Available itinerary days.
    const [days, setDays] = useState<ItineraryDay[]>([])
    const [daysLoading, setDaysLoading] = useState(Boolean(proposal))
    const [daysError, setDaysError] = useState('')
    const [daysRetryCount, setDaysRetryCount] = useState(0)
    // Form request and error state.
    const [submitting, setSubmitting] = useState(false)
    const [validationError, setValidationError] = useState('')
    const [requestError, setRequestError] = useState('')
    const [refreshingProposal, setRefreshingProposal] = useState(false)
    const [proposalRefreshFailed, setProposalRefreshFailed] = useState(false)
    const [accessBlocked, setAccessBlocked] = useState(false)
    const [draft, setDraft] = useState<AdoptProposalRequest>({
        itineraryDayId: '',
        title: proposal?.title ?? '',
        startTime: '',
        endTime: null,
        location: null,
        description: proposal?.description ?? null,
    })

    // The effect only synchronizes itinerary days with the API.
    const proposalId = proposal?.id

    useEffect(() => {
        if (!proposalId) return

        let active = true

        async function loadDays(): Promise<void> {
            try {
                const result = await getTripDays(tripId)

                if (active) {
                    setDays(result.days)
                }
            } catch (error) {
                if (active) {
                    onRequestError?.(error)
                    setDaysError(t('proposals.adopt.daysError'))
                }
            } finally {
                if (active) {
                    setDaysLoading(false)
                }
            }
        }

        void loadDays()

        return () => {
            active = false
        }
    }, [tripId, proposalId, daysRetryCount, onRequestError])

    function retryDays(): void {
        if (daysLoading || submitting) return

        setDaysLoading(true)
        setDaysError('')
        setDays([])
        setDaysRetryCount((count) => count + 1)
    }

    // Do not close the form while submitting.
    function close(): void {
        if (!submitting) onClose()
    }

    async function refreshProposal(): Promise<void> {
        if (!proposal || refreshingProposal) return

        setRefreshingProposal(true)
        setProposalRefreshFailed(false)

        try {
            const result = await getProposal(tripId, proposal.id)
            onProposalUpdated(result.proposal)
        } catch (error) {
            onRequestError?.(error)
            setProposalRefreshFailed(true)
        } finally {
            setRefreshingProposal(false)
        }
    }

    // Validate and send the adoption request.
    async function submit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault()

        if (
            !proposal ||
            submitting ||
            daysLoading ||
            daysError ||
            refreshingProposal ||
            proposalRefreshFailed ||
            accessBlocked
        ) {
            return
        }

        if (proposal.status !== 'PENDING' || !proposal.voteSummary.canAdopt) {
            return
        }

        setValidationError('')
        setRequestError('')

        const error = validateDraft(draft, days)
        if (error) {
            setValidationError(error)
            return
        }

        setSubmitting(true)

        try {
            const result = await adoptProposal(tripId, proposal.id, {
                itineraryDayId: draft.itineraryDayId,
                title: draft.title.trim(),
                startTime: draft.startTime,
                endTime: draft.endTime || null,
                location: draft.location?.trim() || null,
                description: draft.description?.trim() || null,
            })

            onAdopted(result)
        } catch (error) {
            onRequestError?.(error)
            setRequestError(adoptionError(error))

            if (error instanceof ApiError) {
                if (
                    error.code === 'AUTHENTICATION_REQUIRED' ||
                    error.code === 'TRIP_NOT_FOUND' ||
                    error.code === 'MEMBERSHIP_REQUIRED' ||
                    error.code === 'ACCESS_DENIED' ||
                    error.code === 'PROPOSAL_NOT_FOUND'
                ) {
                    setAccessBlocked(true)
                }

                if (
                    error.code === 'PROPOSAL_MAJORITY_LOST' ||
                    error.code === 'PROPOSAL_ALREADY_ACCEPTED'
                ) {
                    await refreshProposal()
                }
            }
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Modal
            open={proposal !== null}
            onClose={close}
            title={t('proposals.adopt.title')}
            footer={
                <>
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={submitting}
                        onClick={close}
                    >
                        {t('common.actions.cancel')}
                    </Button>

                    <Button
                        type="submit"
                        form={formId}
                        isLoading={submitting}
                        disabled={
                            submitting ||
                            daysLoading ||
                            !!daysError ||
                            days.length === 0 ||
                            refreshingProposal ||
                            proposalRefreshFailed ||
                            accessBlocked ||
                            proposal?.status !== 'PENDING' ||
                            !proposal?.voteSummary.canAdopt
                        }
                    >
                        {t('proposals.adopt.action')}
                    </Button>
                </>
            }
        >
            {daysLoading && (
                <p role="status">{t('proposals.adopt.loadingDays')}</p>
            )}

            {daysError && (
                <div className="space-y-2">
                    <p role="alert">{daysError}</p>

                    <Button
                        type="button"
                        variant="secondary"
                        disabled={daysLoading || submitting}
                        onClick={retryDays}
                    >
                        {t('common.actions.retry')}
                    </Button>
                </div>
            )}

            {!daysLoading && !daysError && days.length === 0 && proposal && (
                <p>{t('proposals.adopt.noDays')}</p>
            )}

            <form
                id={formId}
                noValidate
                className="space-y-4"
                onSubmit={(event) => void submit(event)}
            >
                <Select
                    label={t('activities.fields.day')}
                    value={draft.itineraryDayId}
                    disabled={submitting || daysLoading || !!daysError}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            itineraryDayId: event.currentTarget.value,
                        })
                        setValidationError('')
                    }}
                >
                    <option value="">{t('proposals.adopt.selectDay')}</option>

                    {days.map((day) => (
                        <option key={day.id} value={day.id}>
                            {t('trips.workspace.days.day')} {day.dayNumber} ·{' '}
                            {day.date}
                        </option>
                    ))}
                </Select>

                <Input
                    label={t('activities.fields.title')}
                    value={draft.title}
                    required
                    disabled={submitting}
                    maxLength={161}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            title: event.currentTarget.value,
                        })
                        setValidationError('')
                    }}
                />

                <Input
                    label={t('activities.fields.startTime')}
                    type="time"
                    value={draft.startTime}
                    required
                    disabled={submitting}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            startTime: event.currentTarget.value,
                        })
                        setValidationError('')
                    }}
                />

                <Input
                    label={t('activities.fields.endTime')}
                    type="time"
                    value={draft.endTime ?? ''}
                    disabled={submitting}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            endTime: event.currentTarget.value || null,
                        })
                        setValidationError('')
                    }}
                />

                <Input
                    label={t('activities.fields.location')}
                    value={draft.location ?? ''}
                    disabled={submitting}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            location: event.currentTarget.value,
                        })
                        setValidationError('')
                    }}
                />

                <Textarea
                    label={t('activities.fields.description')}
                    value={draft.description ?? ''}
                    disabled={submitting}
                    onChange={(event) => {
                        setDraft({
                            ...draft,
                            description: event.currentTarget.value,
                        })
                        setValidationError('')
                    }}
                />

                {validationError && (
                    <p role="alert" className="text-danger">
                        {validationError}
                    </p>
                )}

                {requestError && (
                    <p role="alert" className="text-danger">
                        {requestError}
                    </p>
                )}

                {refreshingProposal && (
                    <p role="status">{t('proposals.adopt.refreshing')}</p>
                )}

                {proposalRefreshFailed && (
                    <div className="space-y-2">
                        <p role="alert" className="text-danger">
                            {t('proposals.adopt.refreshError')}
                        </p>

                        <Button
                            type="button"
                            variant="secondary"
                            disabled={submitting || refreshingProposal}
                            onClick={() => void refreshProposal()}
                        >
                            {t('common.actions.retry')}
                        </Button>
                    </div>
                )}

                {submitting && (
                    <p role="status">{t('proposals.adopt.submitting')}</p>
                )}
            </form>
        </Modal>
    )
}
