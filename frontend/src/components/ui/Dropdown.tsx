import { useState, useRef, useEffect, type ReactNode } from 'react'
import { Button } from './Button'
import type { ButtonSize } from './buttonStyles'

type DropdownProps = {
    trigger: ReactNode
    label: string
    children: ReactNode
    size?: ButtonSize
    panelClassName?: string
}

export function Dropdown({
    trigger,
    label,
    children,
    size = 'icon',
    panelClassName = 'w-80',
}: DropdownProps) {
    const [isOpen, setIsOpen] = useState(false)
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
        <div ref={dropdownRef} className="sm:relative">
            <Button
                ref={buttonRef}
                variant="ghost"
                size={size}
                aria-label={label}
                aria-expanded={isOpen}
                onClick={() => setIsOpen(!isOpen)}
            >
                {trigger}
            </Button>

            {isOpen && (
                <div
                    className={`absolute right-0 top-full z-10 mt-2 max-w-[calc(100vw-2rem)] rounded-card border border-border bg-surface p-4 shadow-modal ${panelClassName}`}
                >
                    {children}
                </div>
            )}
        </div>
    )
}
