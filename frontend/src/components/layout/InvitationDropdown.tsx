import { useState, useContext, useRef, useEffect } from 'react'
import { Bell } from 'lucide-react'
import { Button } from '../ui/Button'
import { t } from '../../shared/i18n/translation'
import { PendingInvitationsSection } from '../trips/PendingInvitationsSection'
import { TripRefreshContext } from '../../contexts/TripRefreshContext'
import { usePendingInvitations } from '../../hooks/usePendingInvitations'

export function InvitationDropdown() {
    const [isOpen, setIsOpen] = useState(false)
    const refreshTrips = useContext(TripRefreshContext)
    const invitationData = usePendingInvitations(() => refreshTrips?.())
    const invitationCount = invitationData.invitations.length
    const dropdownRef = useRef<HTMLDivElement>(null)
    const buttonRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (!isOpen) return

        function handlePointerDown(event: PointerEvent) {
            if (
                event.target instanceof Node &&
                !dropdownRef.current?.contains(event.target)
            ) {
                setIsOpen(false)
            }
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setIsOpen(false)
                buttonRef.current?.focus()
            }
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown)

        return () => {
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [isOpen])

    return (
        <div ref={dropdownRef} className="relative">
            <Button
                ref={buttonRef}
                variant="ghost"
                size="icon"
                aria-label={`${t('membership.pending.title')} (${invitationCount})`}
                aria-expanded={isOpen}
                onClick={() => setIsOpen(!isOpen)}
            >
                <Bell size={20} />
                {invitationCount > 0 && (
                    <span
                        aria-hidden="true"
                        className="absolute top-0 right-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-caption font-medium text-surface"
                    >
                        {invitationCount > 99 ? '99+' : invitationCount}
                    </span>
                )}
            </Button>

            {isOpen && (
                <div className="absolute right-0 top-full z-10 mt-2 w-80 rounded-card border border-border bg-surface p-4 shadow-modal">
                    <PendingInvitationsSection {...invitationData} />
                </div>
            )}
        </div>
    )
}
