import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import SkillCreateForms from '../components/SkillCreateForms'
import CsvImport, { type CsvRow, type ImportResult } from '../components/CsvImport'

const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
type Level = typeof LEVELS[number]
const UNREGISTERED = 'unregistered' as const
const IGNORED = 'ignored' as const
type Column = Level | typeof UNREGISTERED
const DEFAULT_ORDER: Column[] = [UNREGISTERED, ...LEVELS]

export default function MySkills() {
    const auth = useAuth()
    const [userSkills, setUserSkills] = useState<any[]>([])
    const [skills, setSkills] = useState<any[]>([])
    const [categories, setCategories] = useState<any[]>([])
    const [ignoredIds, setIgnoredIds] = useState<string[]>([])
    const [columnOrder, setColumnOrder] = useState<Column[]>(DEFAULT_ORDER)
    const [dragSkillId, setDragSkillId] = useState<string | null>(null)
    const [dragEntryId, setDragEntryId] = useState<string | null>(null)
    const [dragColumn, setDragColumn] = useState<Column | null>(null)
    const [overColumn, setOverColumn] = useState<Column | typeof IGNORED | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const [messageType, setMessageType] = useState<'error' | 'success' | 'info' | null>(null)

    useEffect(() => {
        if (!auth.user?.id) return
        Promise.all([
            axios.get(`/api/users/${auth.user.id}/skills`),
            axios.get('/api/skills'),
            axios.get(`/api/users/${auth.user.id}/ignored-skills`),
            axios.get('/api/categories'),
        ]).then(([userSkillsRes, skillsRes, ignoredRes, categoriesRes]) => {
            setUserSkills(userSkillsRes.data)
            setSkills(skillsRes.data)
            setIgnoredIds(ignoredRes.data)
            setCategories(categoriesRes.data)
        }).catch(() => {
            showResult('Failed to load skills.', 'error')
        })
    }, [auth.user?.id])

    const skillName = (skillId: string) =>
        skills.find(s => s.id === skillId)?.name || skillId

    const registeredIds = new Set(userSkills.map(s => s.skill_id))
    const ignoredSet = new Set(ignoredIds)

    // A skill is in exactly one place: registered (in a level), ignored, or unregistered
    const unregistered = skills.filter(s => !registeredIds.has(s.id) && !ignoredSet.has(s.id))
    const ignored = skills.filter(s => ignoredSet.has(s.id) && !registeredIds.has(s.id))

    const showResult = (text: string, type: 'error' | 'success') => {
        setMessage(text)
        setMessageType(type)
    }

    // Adds or updates the user's skills from pasted CSV (`skill,level`, as in server/db_bootstrap/user_skills.csv; an
    // email column is ignored). Unlike the project import this saves straight away: new skills are added (un-ignoring
    // them if needed) and existing ones move to the given level. Skills not in the CSV are left alone.
    const importSkills = async (rows: CsvRow[]): Promise<ImportResult> => {
        const userId = auth.user?.id
        if (!userId) return { error: 'Sign in to import skills.' }
        if (!('skill' in rows[0]) || !('level' in rows[0])) return { error: 'The CSV needs “skill” and “level” columns.' }

        const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
        const byName = new Map(skills.map(s => [key(s.name), s]))
        const warnings: string[] = []
        const wanted = new Map<string, Level>() // skill id -> level; a later row for the same skill wins
        rows.forEach((row, i) => {
            const line = i + 2 // the header is line 1
            const skill = byName.get(key(row.skill || ''))
            const level = (row.level || '').toLowerCase() as Level
            if (!row.skill) return warnings.push(`Line ${line}: no skill given.`)
            if (!skill) return warnings.push(`Line ${line}: no skill called “${row.skill}”. Create it first.`)
            if (!LEVELS.includes(level)) return warnings.push(`Line ${line}: “${row.level}” isn’t a level (${LEVELS.join(', ')}).`)
            if (wanted.has(skill.id)) warnings.push(`Line ${line}: ${skill.name} appears more than once; using this row.`)
            wanted.set(skill.id, level)
        })
        if (!wanted.size) return { error: 'No rows could be used.', warnings }

        let added = 0, changed = 0, unchanged = 0
        for (const [skillId, level] of wanted) {
            const entry = userSkills.find(s => s.skill_id === skillId)
            try {
                if (entry && entry.level === level) unchanged++
                else if (entry) {
                    await axios.put(`/api/user-skills/${entry.id}`, { level })
                    changed++
                } else {
                    if (ignoredSet.has(skillId)) await axios.delete(`/api/users/${userId}/ignored-skills/${skillId}`)
                    await axios.post(`/api/users/${userId}/skills`, { skill_id: skillId, level })
                    added++
                }
            } catch (error: any) {
                warnings.push(`${skillName(skillId)}: ${error.response?.data?.error || 'failed to save'}.`)
            }
        }
        // Reload rather than patch state, so the board matches the server even after partial failures
        const [mine, ignoredRes] = await Promise.all([
            axios.get(`/api/users/${userId}/skills`),
            axios.get(`/api/users/${userId}/ignored-skills`),
        ])
        setUserSkills(mine.data)
        setIgnoredIds(ignoredRes.data)
        return { success: `Imported: ${added} added, ${changed} changed level, ${unchanged} already at that level.`, warnings }
    }

    const clearDrag = () => {
        setDragSkillId(null)
        setDragEntryId(null)
        setDragColumn(null)
        setOverColumn(null)
    }

    // Swap a column into the position of another column
    const moveColumn = (from: Column, to: Column) => {
        if (from === to) return
        setColumnOrder(prev => {
            const fromIdx = prev.indexOf(from)
            const toIdx = prev.indexOf(to)
            const next = prev.filter(c => c !== from)
            const insertAt = next.indexOf(to) + (fromIdx < toIdx ? 1 : 0)
            next.splice(insertAt, 0, from)
            return next
        })
    }

    // Existing entry: change its level
    const changeLevel = async (entryId: string, level: Level) => {
        const entry = userSkills.find(s => s.id === entryId)
        if (!entry || entry.level === level) return

        const previous = userSkills
        setUserSkills(prev => prev.map(s => (s.id === entryId ? { ...s, level } : s)))
        try {
            await axios.put(`/api/user-skills/${entryId}`, { level })
            showResult(`Moved to ${level}.`, 'success')
        } catch (error: any) {
            setUserSkills(previous)
            showResult(error.response?.data?.error || 'Failed to update level.', 'error')
        }
    }

    // Unregistered or ignored skill: add at a level (un-ignoring it first if needed)
    const addSkill = async (skillId: string, level: Level) => {
        if (!auth.user?.id) return
        try {
            if (ignoredSet.has(skillId)) {
                await axios.delete(`/api/users/${auth.user.id}/ignored-skills/${skillId}`)
                setIgnoredIds(prev => prev.filter(id => id !== skillId))
            }
            const res = await axios.post(`/api/users/${auth.user.id}/skills`, { skill_id: skillId, level })
            setUserSkills(prev => [...prev, res.data])
            showResult(`Added ${skillName(skillId)} at ${level}.`, 'success')
        } catch (error: any) {
            showResult(error.response?.data?.error || 'Failed to add skill.', 'error')
        }
    }

    // Registered entry: remove it (it becomes unregistered)
    const removeSkill = async (entryId: string) => {
        const previous = userSkills
        setUserSkills(prev => prev.filter(s => s.id !== entryId))
        try {
            await axios.delete(`/api/user-skills/${entryId}`)
            showResult('Skill removed.', 'success')
        } catch (error: any) {
            setUserSkills(previous)
            showResult(error.response?.data?.error || 'Failed to remove skill.', 'error')
        }
    }

    // Unregistered skill: move into the Ignored box
    const ignoreSkill = async (skillId: string) => {
        if (!auth.user?.id) return
        setIgnoredIds(prev => [...prev, skillId])
        try {
            await axios.post(`/api/users/${auth.user.id}/ignored-skills`, { skill_id: skillId })
            showResult(`Ignoring ${skillName(skillId)}.`, 'success')
        } catch (error: any) {
            setIgnoredIds(prev => prev.filter(id => id !== skillId))
            showResult(error.response?.data?.error || 'Failed to ignore skill.', 'error')
        }
    }

    // Ignored skill: move back to Unregistered
    const unignoreSkill = async (skillId: string) => {
        if (!auth.user?.id) return
        const previous = ignoredIds
        setIgnoredIds(prev => prev.filter(id => id !== skillId))
        try {
            await axios.delete(`/api/users/${auth.user.id}/ignored-skills/${skillId}`)
            showResult(`Restored ${skillName(skillId)}.`, 'success')
        } catch (error: any) {
            setIgnoredIds(previous)
            showResult(error.response?.data?.error || 'Failed to restore skill.', 'error')
        }
    }

    // Move every ignored skill back to Unregistered
    const restoreAllIgnored = async () => {
        if (!auth.user?.id || ignoredIds.length === 0) return
        const previous = ignoredIds
        setIgnoredIds([])
        try {
            const res = await axios.delete(`/api/users/${auth.user.id}/ignored-skills`)
            showResult(`Restored ${res.data.restored} skill(s).`, 'success')
        } catch (error: any) {
            setIgnoredIds(previous)
            showResult(error.response?.data?.error || 'Failed to restore skills.', 'error')
        }
    }

    const handleDrop = (column: Column | typeof IGNORED) => {
        if (column === UNREGISTERED) {
            if (dragEntryId) removeSkill(dragEntryId)
            else if (dragSkillId && ignoredSet.has(dragSkillId)) unignoreSkill(dragSkillId)
        } else if (column === IGNORED) {
            if (dragEntryId) showResult('Remove this skill from your levels before ignoring it.', 'error')
            else if (dragSkillId && !ignoredSet.has(dragSkillId)) ignoreSkill(dragSkillId)
        } else {
            if (dragEntryId) changeLevel(dragEntryId, column)
            else if (dragSkillId) addSkill(dragSkillId, column)
        }
        clearDrag()
    }

    // Drop handlers for a column. Skill drags go to handleDrop; column drags reorder.
    // stop = true for the Ignored box, which sits inside the Unregistered column.
    const columnHandlers = (column: Column | typeof IGNORED, stop = false) => ({
        onDragOver: (e: React.DragEvent) => {
            if (dragColumn) {
                // Let the outer column handle reordering
                if (!stop) e.preventDefault()
                if (!stop) setOverColumn(column)
                return
            }
            e.preventDefault()
            if (stop) e.stopPropagation()
            setOverColumn(column)
        },
        onDragLeave: (e: React.DragEvent) => {
            if (!dragColumn && stop) e.stopPropagation()
            setOverColumn(null)
        },
        onDrop: (e: React.DragEvent) => {
            if (dragColumn) {
                if (stop) return // bubbles to the outer column, which does the reorder
                e.preventDefault()
                moveColumn(dragColumn, column as Column)
                clearDrag()
                return
            }
            e.preventDefault()
            if (stop) e.stopPropagation()
            handleDrop(column)
        },
    })

    // A skill card: drag it to a column, or click it (or focus it and press Enter/Space) for the quick move:
    // unregistered -> beginner, any level -> unregistered. The browser doesn't fire a click after a drag.
    const renderCard = (
        key: string,
        name: string,
        onStart: (e: React.DragEvent) => void,
        dragging: boolean,
        onActivate: () => void,
        hint: string,
    ) => (
        <div
            key={key}
            draggable
            onDragStart={onStart}
            onDragEnd={clearDrag}
            role="button"
            tabIndex={0}
            title={hint}
            aria-label={`${name}: ${hint.toLowerCase()}`}
            onClick={onActivate}
            onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onActivate()
                }
            }}
            className={`cursor-grab rounded border border-slate-200 bg-slate-50 p-3 hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:cursor-grabbing ${dragging ? 'opacity-50' : ''
                }`}
        >
            <div className="font-medium">{name}</div>
        </div>
    )

    const startSkillDrag = (skillId: string) => (e: React.DragEvent) => {
        e.dataTransfer.setData('text/plain', skillId)
        e.dataTransfer.effectAllowed = 'move'
        setDragSkillId(skillId)
        setDragEntryId(null)
    }

    const startEntryDrag = (entryId: string) => (e: React.DragEvent) => {
        e.dataTransfer.setData('text/plain', entryId)
        e.dataTransfer.effectAllowed = 'move'
        setDragEntryId(entryId)
        setDragSkillId(null)
    }

    // Column headers are the handles for reordering
    const startColumnDrag = (column: Column) => (e: React.DragEvent) => {
        e.dataTransfer.setData('application/x-column', column)
        e.dataTransfer.effectAllowed = 'move'
        setDragColumn(column)
    }

    const columnBody = 'flex-1 space-y-2 overflow-y-auto p-3'
    const columnStyle = { maxHeight: '70vh' }
    const columnClass = (column: Column) =>
        `flex flex-col rounded border shadow-sm ${overColumn === column && (dragColumn || dragSkillId || dragEntryId)
            ? 'border-blue-500 bg-blue-50'
            : 'border-slate-200 bg-white'
        }`

    const renderUnregisteredColumn = () => (
        <div className={columnClass(UNREGISTERED)} {...columnHandlers(UNREGISTERED)}>
            <div
                draggable
                onDragStart={startColumnDrag(UNREGISTERED)}
                onDragEnd={clearDrag}
                title="Drag to reorder"
                className="cursor-move border-b border-slate-200 p-3 font-semibold"
            >
                <span className="mr-2 text-slate-400">⠿</span>
                Unregistered <span className="text-sm font-normal text-slate-500">({unregistered.length})</span>
            </div>

            <div className="p-3 pb-0">
                <div
                    {...columnHandlers(IGNORED, true)}
                    className={`flex flex-col rounded border border-dashed ${overColumn === IGNORED && (dragSkillId || dragEntryId)
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-slate-300 bg-slate-100'
                        }`}
                >
                    <div className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Ignored ({ignored.length})
                    </div>
                    <div className="h-20 space-y-1 overflow-y-auto p-2">
                        {ignored.map(skill => (
                            <div
                                key={skill.id}
                                draggable
                                onDragStart={e => { e.stopPropagation(); startSkillDrag(skill.id)(e) }}
                                onDragEnd={clearDrag}
                                role="button"
                                tabIndex={0}
                                title="Click to move back to Unregistered"
                                aria-label={`${skill.name}: click to move back to unregistered`}
                                onClick={() => unignoreSkill(skill.id)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault()
                                        unignoreSkill(skill.id)
                                    }
                                }}
                                className={`cursor-grab rounded border border-slate-200 bg-white px-2 py-1 text-sm hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:cursor-grabbing ${dragSkillId === skill.id ? 'opacity-50' : ''
                                    }`}
                            >
                                {skill.name}
                            </div>
                        ))}
                        {ignored.length === 0 && (
                            <div className="text-xs text-slate-400">Drop skills here to hide them</div>
                        )}
                    </div>
                </div>
            </div>

            <div className={columnBody} style={columnStyle}>
                {unregistered.map(skill =>
                    renderCard(skill.id, skill.name, startSkillDrag(skill.id), dragSkillId === skill.id,
                        () => addSkill(skill.id, 'beginner'), 'Click to add at beginner')
                )}
                {unregistered.length === 0 && (
                    <div className="text-sm text-slate-400">Nothing left to add</div>
                )}
            </div>
        </div>
    )

    const renderLevelColumn = (level: Level) => {
        const cards = userSkills.filter(s => s.level === level)
        return (
            <div className={columnClass(level)} {...columnHandlers(level)}>
                <div
                    draggable
                    onDragStart={startColumnDrag(level)}
                    onDragEnd={clearDrag}
                    title="Drag to reorder"
                    className="cursor-move border-b border-slate-200 p-3 font-semibold capitalize"
                >
                    <span className="mr-2 text-slate-400">⠿</span>
                    {level} <span className="text-sm font-normal text-slate-500">({cards.length})</span>
                </div>
                <div className={columnBody} style={columnStyle}>
                    {cards.map(card =>
                        renderCard(card.id, skillName(card.skill_id), startEntryDrag(card.id), dragEntryId === card.id,
                            () => removeSkill(card.id), 'Click to remove (back to Unregistered)')
                    )}
                    {cards.length === 0 && (
                        <div className="text-sm text-slate-400">Drop skills here</div>
                    )}
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div className="rounded bg-white p-6 shadow-sm border border-slate-200">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div>
                        <h2 className="text-2xl font-bold">My skills</h2>
                        <p className="text-slate-600">
                            Drag a skill from &quot;Unregistered&quot; into a level to add it. Drop it on the &quot;Ignored&quot; box to hide it
                            without adding it. Drag between levels to change your level, and drag back to &quot;Unregistered&quot; to remove it.
                            Or click: an unregistered skill goes to beginner, and an ignored skill or one at any level goes back to unregistered.
                            Drag a column header (⠿) onto another column to reorder columns.
                        </p>
                    </div>
                    <button
                        onClick={restoreAllIgnored}
                        disabled={ignored.length === 0}
                        className="shrink-0 rounded bg-slate-100 px-4 py-2 text-slate-700 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        Restore all ignored
                    </button>
                </div>
                {message && <div className="mt-4"><Alert type={messageType ?? 'info'} message={message} /></div>}
            </div>

            {/* New skills land in Unregistered */}
            <SkillCreateForms
                skills={skills}
                categories={categories}
                onSkillCreated={skill => setSkills(prev => [...prev, skill])}
                onCategoryCreated={category => setCategories(prev => [...prev, category])}
                onResult={showResult}
                skillCreatedHint="Drag it into a level to add it."
            />

            <CsvImport
                title="Add skills from CSV"
                actionLabel="Add skills"
                example={['skill,level', 'Python,advanced', 'Mission planning,beginner'].join('\n')}
                help={<>
                    Paste CSV with a header row and the columns <code>skill</code> and <code>level</code>{' '}
                    ({LEVELS.join(', ')}). Skills are matched by name, ignoring case. This saves straight away: new skills are
                    added and ones you already have move to the given level. Skills not in the CSV are left as they are.
                </>}
                onImport={importSkills}
            />

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
                {columnOrder.map(column => (
                    <React.Fragment key={column}>
                        {column === UNREGISTERED ? renderUnregisteredColumn() : renderLevelColumn(column)}
                    </React.Fragment>
                ))}
            </div>
        </div>
    )
}