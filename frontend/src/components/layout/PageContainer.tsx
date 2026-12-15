import type { ReactNode } from 'react'
import { Header } from './Header'

type PageContainerProps = {
    children: ReactNode
    className?: string
    size?: 'compact' | 'wide'
    variant?: 'default' | 'auth'
}

// Define the maximum width for each page layout.
const sizeStyles = {
    compact: 'max-w-[440px]',
    wide: 'max-w-[1152px]',
}

// Center page content with a selectable width and consistent spacing.
export function PageContainer({
    children,
    className = '',
    size = 'wide',
    variant = 'default',
}: PageContainerProps) {
    return (
        <div className="flex min-h-screen flex-col">
            {variant === 'default' && <Header />}
            <main className={`mx-auto w-full flex-1 ${sizeStyles[size]} px-4 py-12 ${className}`}>
                {children}
            </main>
            {variant === 'default' && <footer>Footer</footer>}
        </div>
    )
}
