import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'

interface Metrics {
    teams: number
    users: number | null
    skills: number
    projects: number
}

// From GET /api/stats/skills: a skill's score and how many projects add to it
type SkillCount = { skill_id: string; name: string; score: number; projects: number }
type SkillStats = { requested: SkillCount[]; missing: SkillCount[] }

const cards = [
    { label: 'Teams', field: 'teams', accent: 'from-sky-500 to-indigo-500' },
    { label: 'Users', field: 'users', accent: 'from-emerald-500 to-teal-500' },
    { label: 'Skills', field: 'skills', accent: 'from-violet-500 to-fuchsia-500' },
    { label: 'Projects', field: 'projects', accent: 'from-amber-500 to-orange-500' }
]

export default function Home() {
    const [metrics, setMetrics] = useState<Metrics | null>(null)
    const [skillStats, setSkillStats] = useState<SkillStats | null>(null)
    // Reload when sign-in completes: the user count needs the auth header, which is set after first render
    const userId = useAuth().user?.id

    useEffect(() => {
        Promise.all([
            axios.get('/api/teams'),
            // Listing users needs sign-in: signed-out visitors see "-" for the user count
            axios.get('/api/users').catch(() => ({ data: null })),
            axios.get('/api/skills'),
            axios.get('/api/projects'),
            axios.get('/api/stats/skills', { params: { limit: 8 } }),
        ]).then(([teams, users, skills, projects, stats]) => {
            setMetrics({
                teams: teams.data.length,
                users: users.data ? users.data.length : null,
                skills: skills.data.length,
                projects: projects.data.length
            })

            setSkillStats(stats.data)
        })
    }, [userId])

    return (
        <div className="space-y-8">
            <section className="rounded-[2rem] bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-10 text-white shadow-2xl shadow-slate-500/10">
                <div className="max-w-3xl space-y-4">
                    <p className="text-sm uppercase tracking-[0.35em] text-sky-300">Team skills dashboard</p>
                    <h1 className="text-4xl font-semibold tracking-tight">Link teams, projects, skills, and people within one simple app.</h1>
                    <p className="max-w-2xl text-slate-200">A lightweight workspace for teams to track users, skills, projects and find people who fit requirements quickly.</p>
                    <div className="mt-6 flex flex-wrap gap-3">
                        <Link to="/projects" className="rounded-full bg-white/10 px-5 py-3 text-sm font-semibold text-white shadow hover:bg-white/20">Browse projects</Link>
                        <Link to="/users" className="rounded-full bg-slate-800/70 px-5 py-3 text-sm font-semibold text-slate-100 shadow hover:bg-slate-700/80">Browse users</Link>
                    </div>
                </div>
            </section>

            <section className="grid gap-6 lg:grid-cols-4">
                {cards.map(card => (
                    <div key={card.field} className={`rounded-[1.5rem] border border-white/10 bg-white/80 p-6 shadow-lg shadow-slate-500/5 backdrop-blur-sm`}>
                        <div className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">{card.label}</div>
                        <div className="mt-4 flex items-end gap-3">
                            <div className={`h-12 w-12 rounded-3xl bg-gradient-to-br ${card.accent} shadow-inner shadow-slate-700/10`} />
                            <div>
                                <div className="text-4xl font-semibold text-slate-900">{(metrics as any)?.[card.field] ?? '-'}</div>
                                <div className="text-sm text-slate-500">Total {card.label.toLowerCase()}</div>
                            </div>
                        </div>
                    </div>
                ))}
            </section>

            <section className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
                <div className="grid gap-6 md:grid-cols-2">
                    <SkillRanking
                        title="Top requested skills"
                        description="Score: the sum of the levels projects require it at (beginner 1 … expert 4)."
                        skills={skillStats?.requested}
                        chip="bg-slate-100 text-slate-700"
                        badge="bg-white text-slate-600"
                        empty="No project requires a skill yet."
                    />
                    <SkillRanking
                        title="Top missing skills"
                        description="Score: for each project, how many levels its team’s best member falls short of the required level (no one = 0). Projects without a team count too."
                        skills={skillStats?.missing}
                        chip="bg-rose-50 text-rose-800 ring-1 ring-rose-200"
                        badge="bg-white text-rose-700"
                        empty="Every project’s team covers its required skills."
                    />
                </div>

                <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h2 className="text-2xl font-semibold text-slate-900">Quick actions</h2>
                    <div className="mt-6 grid gap-3">
                        {[
                            { label: 'Projects', path: '/projects' },
                            { label: 'Teams', path: '/teams' },
                            { label: 'Users', path: '/users' },
                            { label: 'Skills', path: '/skills' },
                            { label: 'Categories', path: '/categories' },
                            { label: 'Search', path: '/search' }
                        ].map(action => (
                            <Link key={action.path} to={action.path} className="rounded-3xl border border-slate-200 bg-slate-50 px-5 py-4 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100">
                                {action.label}
                            </Link>
                        ))}
                    </div>
                </div>
            </section>
        </div>
    )
}

// A ranked list of skills with their scores (the chip's number; the tooltip adds the project count), for the dashboard
function SkillRanking({ title, description, skills, chip, badge, empty }: {
    title: string
    description: string
    skills: SkillCount[] | undefined
    chip: string
    badge: string
    empty: string
}) {
    return (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-2xl font-semibold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
            <div className="mt-6 flex flex-wrap gap-2">
                {!skills && <span className="text-slate-500">Loading…</span>}
                {skills?.length === 0 && <span className="text-slate-500">{empty}</span>}
                {skills?.map(s => (
                    <span
                        key={s.skill_id}
                        title={`Score ${s.score}, from ${s.projects} project${s.projects === 1 ? '' : 's'}`}
                        className={`flex items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5 text-sm font-medium shadow-sm ${chip}`}
                    >
                        {s.name}
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge}`}>{s.score}</span>
                    </span>
                ))}
            </div>
        </div>
    )
}
