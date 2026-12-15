import { createContext } from "react"

type AuthContextValue = {
    username: string
    onLogout: () => Promise<void>
    logoutLoading: boolean
    logoutError: string
}

export const AuthContext = createContext<AuthContextValue | null>(null)
