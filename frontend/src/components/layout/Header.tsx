import { Compass, LogOut } from 'lucide-react'
import { Link } from 'react-router'
import { t } from '../../shared/i18n/translation'
import { useContext } from 'react'
import { AuthContext } from '../../contexts/AuthContext'
import { Button } from '../ui/Button'
import { InvitationDropdown } from './InvitationDropdown'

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

                <div className="flex items-center gap-6">
                    <InvitationDropdown />
                    <div className="flex items-center gap-2">
                        <div className="grid size-9 place-items-center rounded-full bg-selected text-brand font-semibold">
                            {auth.username.charAt(0).toUpperCase()}
                        </div>
                        <span className="text-body font-medium">
                            {auth.username}
                        </span>
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={
                            auth.logoutLoading
                                ? t('auth.logout.pending')
                                : t('auth.logout.action')
                        }
                        isLoading={auth.logoutLoading}
                        onClick={auth.onLogout}
                    >
                        <LogOut size={20} />
                    </Button>
                </div>
            </div>

            {auth.logoutError && (
                <p role="alert" className="text-danger text-small text-center pb-3">
                    {auth.logoutError}
                </p>
            )}
        </header>
    )
}
