export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'

export type ButtonSize = 'default' | 'icon' | 'compact'

// Position the loading indicator without affecting button dimensions.
const layoutStyles = 'relative inline-flex items-center justify-center'

// Control dimensions, shape, and horizontal padding.
const controlStyles = 'rounded-control border'
const sizeStyles = {
    default: 'h-control px-5',
    icon: 'size-control',
    compact: 'h-control px-1 sm:px-2',
}

// Shared font family, size, and weight.
const typographyStyles = 'font-sans text-small font-medium'

// Color transitions respect the user's reduced-motion preference.
const motionStyles =
    'transition-colors duration-(--tc-duration-fast) motion-reduce:transition-none'

// Keyboard focus and the cursor for non-interactive buttons.
const interactionStyles = 'tc-focus disabled:cursor-not-allowed'

const baseStyles = [
    layoutStyles,
    controlStyles,
    typographyStyles,
    motionStyles,
    interactionStyles,
].join(' ')

const variantStyles = {
    primary: [
        'border-transparent bg-brand text-surface', // Default appearance.
        'not-disabled:hover:bg-brand-hover', // Hover feedback.
        'not-disabled:active:bg-brand-pressed', // Pressed feedback.
    ].join(' '),
    secondary: [
        'border-border-control bg-surface text-ink',
        'not-disabled:hover:bg-surface-secondary',
        'not-disabled:active:bg-secondary-pressed',
    ].join(' '),
    danger: [
        'border-transparent bg-danger text-surface',
        'not-disabled:hover:bg-danger-hover',
        'not-disabled:active:bg-danger-pressed',
    ].join(' '),
    ghost: [
        'border-transparent bg-transparent text-muted',
        'not-disabled:hover:bg-surface-secondary not-disabled:hover:text-ink',
        'not-disabled:active:bg-secondary-pressed',
    ].join(' '),
}

// Explicitly disabled buttons share one appearance across all variants.
const disabledStyles =
    'border-disabled-border bg-disabled-bg text-disabled-text'

type ButtonStyleOptions = {
    variant?: ButtonVariant
    size?: ButtonSize
    disabled?: boolean
}

export function buttonStyles({
    variant = 'primary',
    size = 'default',
    disabled = false,
}: ButtonStyleOptions = {}) {
    const appearanceStyles = disabled ? disabledStyles : variantStyles[variant]

    return `${baseStyles} ${sizeStyles[size]} ${appearanceStyles}`
}
