import { Compass } from 'lucide-react'
import { Link } from 'react-router'
import { t } from '../../shared/i18n/translation'
import { useContext } from 'react'
import { AuthContext } from '../../contexts/AuthContext'
import { InvitationDropdown } from './InvitationDropdown'
import { UserDropdown } from './UserDropdown'

export function Header() {
    const auth = useContext(AuthContext)

    if (!auth) return null

    return (
        <header className="bg-surface border-b border-border">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
                <Link
                    to="/home"
                    className="tc-focus flex items-center gap-2 text-brand"
                >
                    <Compass size={28} />
                    <span className="text-section-title font-semibold">
                        {t('app.name')}
                    </span>
                </Link>

                <div className="relative flex items-center gap-2 sm:gap-4">
                    <InvitationDropdown />
                    <UserDropdown />
                </div>
            </div>

            {auth.logoutError && (
                <p
                    role="alert"
                    className="text-danger text-small text-center pb-3"
                >
                    {auth.logoutError}
                </p>
            )}
        </header>
    )
}
