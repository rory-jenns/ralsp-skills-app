import React, { useId, useState } from 'react'
import axios from 'axios'
import { useAuth } from '../auth'

export type Category = { id: string; name: string }
export type Skill = { id: string; name: string; category_id: string | null; tags: string[] }

type Props = {
    skills: Skill[]
    categories: Category[]
    onSkillCreated: (skill: Skill) => void
    onCategoryCreated: (category: Category) => void
    // Shows a success or error message; the page decides where
    onResult: (text: string, type: 'error' | 'success') => void
    // Added to the "Created <skill>." message, e.g. what to do next on this page
    skillCreatedHint?: string
}

// A secondary tool on the page: a recessed grey tray with outlined buttons, so it stands apart from the
// white content cards without drawing the eye ahead of them
const tray = 'rounded border border-dashed border-slate-300 bg-slate-100'
const form = 'flex flex-col gap-3 border-t border-dashed border-slate-300 px-4 py-3 md:flex-row md:items-center'
const label = 'shrink-0 text-sm font-medium text-slate-600 md:w-32'
const field = 'rounded border border-slate-300 bg-white px-3 py-1.5 text-sm'
const button = 'shrink-0 rounded border border-blue-600 bg-white px-4 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50'
const cleanName = (raw: string) => raw.trim().replace(/\s+/g, ' ')

// Whether the forms are shown. Saved in the browser, so it applies on every page that uses them.
const OPEN_KEY = 'skillCreateForms.open'
const readOpen = () => {
    try { return localStorage.getItem(OPEN_KEY) !== 'false' } catch { return true }
}

// "Create a skill" and "Create a category" forms, for any signed-in user. Renders nothing when signed out.
// The header collapses them; the choice is remembered.
// The duplicate checks here are only for quick feedback: the server rejects names that differ only in case.
export default function SkillCreateForms({ skills, categories, onSkillCreated, onCategoryCreated, onResult, skillCreatedHint }: Props) {
    const auth = useAuth()
    const [newSkillName, setNewSkillName] = useState('')
    const [newSkillCategory, setNewSkillCategory] = useState('')
    const [creating, setCreating] = useState(false)
    const [newCategoryName, setNewCategoryName] = useState('')
    const [creatingCategory, setCreatingCategory] = useState(false)
    const [open, setOpen] = useState(readOpen)
    const panelId = useId()

    if (!auth.user) return null

    const toggle = () => {
        const next = !open
        setOpen(next)
        try { localStorage.setItem(OPEN_KEY, String(next)) } catch { /* storage unavailable: just not remembered */ }
    }

    const createSkill = async (e: React.FormEvent) => {
        e.preventDefault()
        const name = cleanName(newSkillName)
        if (!name || !newSkillCategory) return
        if (skills.some(s => s.name?.toLowerCase() === name.toLowerCase())) {
            onResult(`"${name}" already exists.`, 'error')
            return
        }
        setCreating(true)
        try {
            const res = await axios.post('/api/skills', { name, category_id: newSkillCategory })
            onSkillCreated(res.data)
            setNewSkillName('')
            onResult(`Created ${res.data.name}.${skillCreatedHint ? ` ${skillCreatedHint}` : ''}`, 'success')
        } catch (error: any) {
            onResult(error.response?.data?.error || 'Failed to create skill.', 'error')
        } finally {
            setCreating(false)
        }
    }

    // Creates a category, then selects it in the skill form
    const createCategory = async (e: React.FormEvent) => {
        e.preventDefault()
        const name = cleanName(newCategoryName)
        if (!name) return
        if (categories.some(c => c.name?.toLowerCase() === name.toLowerCase())) {
            onResult(`Category "${name}" already exists.`, 'error')
            return
        }
        setCreatingCategory(true)
        try {
            const res = await axios.post('/api/categories', { name })
            onCategoryCreated(res.data)
            setNewSkillCategory(res.data.id)
            setNewCategoryName('')
            onResult(`Created category ${res.data.name}.`, 'success')
        } catch (error: any) {
            onResult(error.response?.data?.error || 'Failed to create category.', 'error')
        } finally {
            setCreatingCategory(false)
        }
    }

    return (
        <div className={tray}>
            <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex w-full items-center justify-between gap-3 rounded px-4 py-2.5 text-left hover:bg-slate-200/60"
            >
                <span className="text-sm font-semibold text-slate-700">Add skills and categories</span>
                <span className="flex items-center gap-1 text-sm text-slate-500">
                    {open ? 'Hide' : 'Show'}
                    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}>
                        <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                    </svg>
                </span>
            </button>

            <div id={panelId} hidden={!open}>
                <form onSubmit={createSkill} className={form}>
                    <span className={label}>New skill</span>
                    <input
                        type="text"
                        value={newSkillName}
                        onChange={e => setNewSkillName(e.target.value)}
                        placeholder="Skill name, e.g. Machine learning"
                        aria-label="Skill name"
                        className={`${field} flex-1`}
                    />
                    <select
                        value={newSkillCategory}
                        onChange={e => setNewSkillCategory(e.target.value)}
                        aria-label="Category"
                        className={`${field} md:w-56`}
                    >
                        <option value="" disabled>Select a category</option>
                        {categories.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <button type="submit" disabled={creating || !newSkillName.trim() || !newSkillCategory} className={button}>
                        {creating ? 'Creating…' : 'Create'}
                    </button>
                </form>

                <form onSubmit={createCategory} className={form}>
                    <span className={label}>New category</span>
                    <input
                        type="text"
                        value={newCategoryName}
                        onChange={e => setNewCategoryName(e.target.value)}
                        placeholder="Category name, e.g. Data science"
                        aria-label="Category name"
                        className={`${field} flex-1`}
                    />
                    <button type="submit" disabled={creatingCategory || !newCategoryName.trim()} className={button}>
                        {creatingCategory ? 'Creating…' : 'Create'}
                    </button>
                </form>
            </div>
        </div>
    )
}
