import { MapPin, CalendarDays } from 'lucide-react'
import type { TripSummary } from '@tripcollab/shared'
import { Link } from 'react-router'
import { Card } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { t } from '../../shared/i18n/translation'

type TripCardProps = {
    trip: TripSummary
}

export function TripCard({ trip }: TripCardProps) {
    const isOwner = trip.currentUserRole === 'OWNER'

    return (
        <Link
            to={`/trips/${trip.id}`}
            aria-label={trip.title}
            className="tc-focus group block h-full rounded-card"
        >
            <Card className="h-full space-y-4 transition duration-(--tc-duration-normal) group-hover:shadow-card-hover motion-safe:group-hover:-translate-y-0.5">
                <div className="flex items-start justify-between gap-4">
                    <h3 className="min-w-0 wrap-anywhere text-card-title font-semibold transition-colors duration-(--tc-duration-normal) group-hover:text-brand group-focus-visible:text-brand">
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

                <div className="space-y-2">
                    <p className="flex items-start gap-2">
                        <MapPin
                            size={18}
                            className="mt-1 shrink-0 text-brand"
                        />
                        <span className="wrap-anywhere">
                            {trip.destination}
                        </span>
                    </p>

                    <p className="flex items-center gap-2 text-small text-muted">
                        <CalendarDays size={18} className="shrink-0" />
                        <span>
                            {trip.startDate} - {trip.endDate}
                        </span>
                    </p>
                </div>

                {trip.description && (
                    <p className="line-clamp-2 wrap-anywhere text-small text-muted">
                        {trip.description}
                    </p>
                )}
            </Card>
        </Link>
    )
}
