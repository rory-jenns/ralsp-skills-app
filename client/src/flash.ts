import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type Flash = { text: string; type: 'error' | 'success' | 'info' }

// A message passed in router state by the page that sent us here (e.g. "Project deleted"), e.g.
// navigate('/projects', { state: { message: { text, type: 'success' } } }). It is then dropped from history so a
// reload doesn't repeat it.
export function useFlash(): Flash | null {
    const location = useLocation()
    const navigate = useNavigate()
    const [flash, setFlash] = useState<Flash | null>(null)
    useEffect(() => {
        const message = (location.state as { message?: Flash } | null)?.message
        if (!message) return
        setFlash(message)
        navigate(location.pathname + location.search, { replace: true, state: null })
    }, [location.state, location.pathname, location.search, navigate])
    return flash
}
