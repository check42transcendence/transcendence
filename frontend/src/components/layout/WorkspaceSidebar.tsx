import { Link, NavLink } from 'react-router'
import {
    CalendarDays,
    Vote,
    Users,
    Info,
    ArrowLeft,
} from 'lucide-react'
import { t } from '../../shared/i18n/translation'
import type { TripDetail } from '@tripcollab/shared'

type WorkspaceSidebarProps = {
    trip: TripDetail | null
}

function getNavLinkStyles({ isActive }: { isActive: boolean }) {
    return `tc-focus flex items-center gap-3 rounded-control px-4 py-3 font-medium transition-colors
        ${isActive
            ? 'bg-selected text-brand'
            : 'text-muted hover:bg-surface-secondary hover:text-ink'
        }`
}

const navItems = [
    {
        to: '.',
        label: 'trips.workspace.nav.itinerary',
        icon: CalendarDays,
    },
    {
        to: 'proposals',
        label: 'proposals.list.title',
        icon: Vote,
    },
    {
        to: 'members',
        label: 'membership.title',
        icon: Users,
    },
    {
        to: 'details',
        label: 'trips.workspace.nav.details',
        icon: Info,
    },
] as const

export function WorkspaceSidebar({ trip }: WorkspaceSidebarProps) {
    return (
        <aside className="lg:border-r lg:border-border lg:pr-6">
            <Link
                to="/home"
                className="tc-focus inline-flex items-center gap-2 text-small text-muted transition-colors hover:text-brand"
            >
                <ArrowLeft size={16} />
                {t('trips.shared.actions.backToHome')}
            </Link>

            {trip && (
                <div className="my-6 border-b border-border pb-6">
                    <h2 className="wrap-anywhere text-section-title font-semibold">
                        {trip.title}
                    </h2>

                    <p className="mt-2 text-small text-muted">
                        {trip.startDate} - {trip.endDate}
                    </p>
                </div>
            )}

            <nav className="flex flex-col gap-2">
                {navItems.map(({ to, label, icon: Icon }) => (
                    <NavLink
                        key={to}
                        to={to}
                        end={to === '.'}
                        className={getNavLinkStyles}
                    >
                        <Icon size={20} />
                        {t(label)}
                    </NavLink>
                ))}
            </nav>
        </aside>
    )
}
