import type { ComponentProps } from 'react'
import { LoaderCircle } from 'lucide-react'
import { buttonStyles, type ButtonVariant, type ButtonSize } from './buttonStyles'

type ButtonProps = ComponentProps<'button'> & {
    variant?: ButtonVariant
    size?: ButtonSize
    isLoading?: boolean
}

// Keep icons and text aligned while preserving button dimensions.
const contentStyles = 'inline-flex items-center justify-center gap-2'

// Center the loading indicator without affecting content layout.
const loadingOverlayStyles =
    'pointer-events-none absolute inset-0 flex items-center justify-center'

// Respect the user's reduced-motion preference.
const loadingIconStyles = 'motion-safe:animate-spin'

export function Button({
    children,
    type = 'button',
    variant = 'primary',
    size = 'default',
    isLoading = false,
    disabled = false,
    className = '',
    ...props
}: ButtonProps) {
    const isDisabled = disabled || isLoading

    return (
        <button
            {...props}
            type={type}
            disabled={isDisabled}
            aria-busy={isLoading || undefined}
            className={`${buttonStyles({ variant, size, disabled })} ${className}`}
        >
            <span
                className={`${contentStyles} ${isLoading ? 'opacity-0' : ''}`}
            >
                {children}
            </span>
            {isLoading && (
                <span aria-hidden="true" className={loadingOverlayStyles}>
                    <LoaderCircle size={16} className={loadingIconStyles} />
                </span>
            )}
        </button>
    )
}
