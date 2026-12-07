import { createContext, useContext } from 'react'

/** Which staff area a shared page is rendered in, so its links and permissions match. */
export interface Portal { base: '/admin' | '/instructor' | '/tutor'; isAdmin: boolean }
export const PortalContext = createContext<Portal>({ base: '/admin', isAdmin: true })
export const usePortal = () => useContext(PortalContext)
