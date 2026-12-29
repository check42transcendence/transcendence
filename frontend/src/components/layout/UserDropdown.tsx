import { useContext } from 'react'
import { ChevronDown, LogOut } from 'lucide-react'
import { AuthContext } from '../../contexts/AuthContext'
import { Dropdown } from '../ui/Dropdown'
import { Button } from '../ui/Button'
import { t } from '../../shared/i18n/translation'

export function UserDropdown() {
    const auth = useContext(AuthContext)

    if (!auth) return null

    return (
        <Dropdown
            label={auth.username}
            size="compact"
            panelClassName="w-48"
            trigger={
                <>
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-selected text-brand font-semibold">
                        {auth.username.charAt(0).toUpperCase()}
                    </span>

                    <span className="hidden max-w-36 truncate text-body font-medium text-ink sm:inline">
                        {auth.username}
                    </span>

                    <ChevronDown size={16} className="hidden sm:block" />
                </>
            }
        >
            <div className="mb-2 border-b border-border pb-3">
                <p className="wrap-anywhere font-medium text-ink">
                    {auth.username}
                </p>
            </div>

            <Button
                variant="ghost"
                className="w-full"
                isLoading={auth.logoutLoading}
                onClick={auth.onLogout}
            >
                <LogOut size={20} />
                {auth.logoutLoading
                    ? t('auth.logout.pending')
                    : t('auth.logout.action')}
            </Button>
        </Dropdown>
    )
}
