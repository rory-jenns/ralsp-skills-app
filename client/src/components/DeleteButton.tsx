import React, { useState } from 'react'

// A "Delete …" button for edit forms that asks once more inline before deleting. `warning` says what else goes
// with it. onDelete does the request; on failure it should throw, and the error text is shown here.
export default function DeleteButton({ label, warning, onDelete }: {
    label: string
    warning: string
    onDelete: () => Promise<void>
}) {
    const [confirming, setConfirming] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const remove = async () => {
        setDeleting(true)
        setError(null)
        try {
            await onDelete()
        } catch (err) {
            const e = err as { response?: { data?: { error?: string } } }
            setError(e.response?.data?.error || 'Failed to delete.')
            setDeleting(false)
        }
    }

    if (!confirming) {
        return (
            <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50"
            >
                {label}
            </button>
        )
    }
    return (
        <div role="alertdialog" aria-label={label} className="w-full space-y-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <p><span className="font-semibold">This can’t be undone.</span> {warning}</p>
            {error && <p className="font-medium text-red-700">{error}</p>}
            <div className="flex gap-2">
                <button
                    type="button"
                    onClick={remove}
                    disabled={deleting}
                    className="rounded bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:opacity-50"
                >
                    {deleting ? 'Deleting…' : 'Yes, delete'}
                </button>
                <button
                    type="button"
                    onClick={() => { setConfirming(false); setError(null) }}
                    disabled={deleting}
                    className="rounded px-4 py-2 text-slate-700 hover:bg-white disabled:opacity-50"
                >
                    Keep it
                </button>
            </div>
        </div>
    )
}
