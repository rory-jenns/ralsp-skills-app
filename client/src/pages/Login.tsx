import React from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import GitHubSignInButton from '../components/GitHubSignInButton'

const ERRORS: Record<string, string> = {
    state: 'Sign-in could not be verified. Please try again.',
    auth: 'GitHub sign-in failed. Please try again.',
}

export default function Login() {
    const auth = useAuth()
    const [params] = useSearchParams()
    const errorCode = params.get('error')
    const error = errorCode ? ERRORS[errorCode] || 'Sign-in failed. Please try again.' : null
    // Set by GitHubCallback from the server's response; passed in router state, not the URL
    const detail = (useLocation().state as { detail?: string } | null)?.detail

    return (
        <div className="max-w-md mx-auto mt-8 space-y-4">
            <h2 className="text-2xl font-semibold">Sign in</h2>
            {error && (
                <div className="text-red-600">
                    {error}
                    {detail && <div className="mt-1 text-sm text-red-700 font-mono break-words">{detail}</div>}
                </div>
            )}
            <p className="text-sm text-slate-600">
                Sign in with your GitHub account. An account is created automatically the first time you sign in.
            </p>
            <div className="flex gap-2 items-center">
                <GitHubSignInButton onClick={auth.login} />
            </div>
        </div>
    )
}
