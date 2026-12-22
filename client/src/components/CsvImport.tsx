import React, { useId, useState } from 'react'
import Papa from 'papaparse'
import Alert from './Alert'

export type CsvRow = Record<string, string>
// What the page did with the rows: an error (nothing filled), or warnings about parts it couldn't use.
// success replaces the default "Form filled…" message (e.g. when the import saves rather than fills a form).
export type ImportResult = { error?: string; warnings?: string[]; success?: string }

type Props = {
    title: string
    // Shown as the text box's placeholder and under "Example"; also documents the columns
    example: string
    help: React.ReactNode
    // May be async, e.g. when importing saves straight away
    onImport: (rows: CsvRow[]) => ImportResult | Promise<ImportResult>
    // The import button's text (default "Fill form")
    actionLabel?: string
}

// A collapsed "Import from CSV" box: paste CSV text, and the page fills its form from the rows.
// Headers are matched case-insensitively; cells are trimmed; blank lines are skipped.
export default function CsvImport({ title, example, help, onImport, actionLabel = 'Fill form' }: Props) {
    const [open, setOpen] = useState(false)
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState<{ type: 'error' | 'success'; text: string; warnings: string[] } | null>(null)
    const panelId = useId()

    const fill = async () => {
        const parsed = Papa.parse<CsvRow>(text.trim(), {
            header: true,
            skipEmptyLines: 'greedy',
            transformHeader: h => h.trim().toLowerCase(),
            transform: v => v.trim(),
        })
        if (parsed.errors.length) {
            const e = parsed.errors[0]
            setResult({ type: 'error', text: `Couldn’t read the CSV${e.row !== undefined ? ` (row ${e.row + 2})` : ''}: ${e.message}`, warnings: [] })
            return
        }
        if (!parsed.data.length) {
            setResult({ type: 'error', text: 'The CSV needs a header row and at least one row of data.', warnings: [] })
            return
        }
        setBusy(true)
        try {
            const { error, warnings = [], success } = await onImport(parsed.data)
            setResult(error
                ? { type: 'error', text: error, warnings: [] }
                : { type: 'success', text: success ?? 'Form filled from the CSV. Check it, then create.', warnings })
        } catch {
            setResult({ type: 'error', text: 'Something went wrong while importing. Reload the page to see what was saved.', warnings: [] })
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="rounded border border-dashed border-slate-300 bg-slate-100">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex w-full items-center justify-between gap-3 rounded px-4 py-2.5 text-left hover:bg-slate-200/60"
            >
                <span className="text-sm font-semibold text-slate-700">{title}</span>
                <span className="text-sm text-slate-500">{open ? 'Hide' : 'Show'}</span>
            </button>
            <div id={panelId} hidden={!open} className="space-y-3 border-t border-dashed border-slate-300 p-4">
                <div className="text-sm text-slate-600">{help}</div>
                <textarea
                    value={text}
                    onChange={e => setText(e.target.value)}
                    rows={6}
                    placeholder={example}
                    aria-label="CSV to import"
                    spellCheck={false}
                    className="w-full rounded border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={fill}
                        disabled={!text.trim() || busy}
                        className="rounded border border-blue-600 bg-white px-4 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {busy ? 'Working…' : actionLabel}
                    </button>
                    <button type="button" onClick={() => setText(example)} className="text-sm text-slate-600 hover:underline">
                        Paste the example
                    </button>
                </div>
                {result && <Alert type={result.type} message={result.text} />}
                {result?.warnings.length ? (
                    <ul className="list-disc space-y-0.5 pl-5 text-sm text-amber-800">
                        {result.warnings.map(w => <li key={w}>{w}</li>)}
                    </ul>
                ) : null}
            </div>
        </div>
    )
}
