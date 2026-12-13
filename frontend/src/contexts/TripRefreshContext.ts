import { createContext } from "react"

export const TripRefreshContext = createContext<(() => void) | null>(null)
