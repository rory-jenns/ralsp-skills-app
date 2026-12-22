import React, { useState } from 'react'
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom'
import Home from './pages/Home'
import Login from './pages/Login'
import MySkills from './pages/MySkills'
import AllSkills from './pages/AllSkills'
import MyTeams from './pages/MyTeams'
import TeamPage from './pages/TeamPage'
import TeamCreate from './pages/TeamCreate'
import ProjectCreate from './pages/ProjectCreate'
import ProjectPage from './pages/ProjectPage'
import UserProfile from './pages/UserProfile'
import Users from './pages/Users'
import Projects from './pages/Projects'
import Teams from './pages/Teams'
import UseAPI from './pages/useAPI'
import GitHubCallback from './pages/GitHubCallback'
import { AuthProvider, useAuth } from './auth'

// Who may see the API page. VITE_API_PAGE_ACCESS = 'all' | 'admin' overrides the default,
// which is everyone in development (npm run dev, docker compose) and admins only in production builds.
const API_PAGE_ACCESS = import.meta.env.VITE_API_PAGE_ACCESS ?? (import.meta.env.DEV ? 'all' : 'admin')
const canSeeApiPage = (user: { role?: string } | null) => API_PAGE_ACCESS === 'all' || user?.role === 'admin'

// Route guard: the API itself is unchanged, this only hides the tester page
function ApiPage() {
    const auth = useAuth()
    if (!canSeeApiPage(auth.user)) {
        return <p className="rounded border border-slate-200 bg-white p-6 text-slate-600 shadow-sm">The API page is only available to admins.</p>
    }
    return <UseAPI />
}

export default function App() {
    function Header() {
        const auth = useAuth()
        const [menuOpen, setMenuOpen] = useState(false)

        // Personal pages first, then a divider, then the pages about everyone
        const personal = [
            ['/', 'Home'],
            ['/my-skills', 'My skills'],
            ...(auth.user ? [['/my-team', 'My teams']] : []),
        ]
        const shared = [
            ['/skills', 'All skills'],
            ['/projects', 'Projects'],
            ['/teams', 'Teams'],
            ...(auth.user ? [['/users', 'Users']] : []),
            ...(canSeeApiPage(auth.user) ? [['/use_api', 'API']] : []),
        ]
        const renderLink = ([to, label]: string[], onClick?: () => void) => (
            <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={onClick}
                className={({ isActive }) => `px-3 py-2 rounded-md text-sm font-medium transition ${isActive ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
            >{label}</NavLink>
        )
        // vertical: the mobile menu, where the divider is a horizontal rule instead of a bar
        const NavLinks = ({ onClick, vertical = false }: { onClick?: () => void; vertical?: boolean }) => (
            <>
                {personal.map(item => renderLink(item, onClick))}
                <span
                    role="separator"
                    aria-orientation={vertical ? 'horizontal' : 'vertical'}
                    className={vertical ? 'my-1 h-px w-full bg-slate-200' : 'mx-3 h-7 w-1 rounded-full bg-slate-300'}
                />
                {shared.map(item => renderLink(item, onClick))}
            </>
        )

        return (
            <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur-xl shadow-sm">
                <div className="max-w-6xl mx-auto px-4 py-4 flex items-center gap-4">
                    <div className="flex items-center gap-3">
                        <div title="Skills App — Link teams, projects, skills, and people within one simple app." role="img" aria-label="Skills App" className="relative h-10 w-10 flex items-center justify-center rounded-lg bg-gradient-to-br from-slate-800 to-slate-600 text-white shadow">
                            <div className="absolute top-1 -translate-y-1/2 px-2 py-0.5 text-[10px] font-bold text-white rounded-md bg-slate-700/60 uppercase tracking-widest">skills</div>
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="h-5 w-5 mt-1" fill="none" stroke="currentColor" aria-hidden>
                                <rect x="3" y="11" width="3" height="10" rx="0.5" fill="currentColor" />
                                <rect x="10.5" y="7" width="3" height="14" rx="0.5" fill="currentColor" />
                                <rect x="18" y="3" width="3" height="18" rx="0.5" fill="currentColor" />
                            </svg>
                        </div>
                    </div>

                    <div className="flex items-center gap-4 flex-1">
                        <nav className="hidden md:flex flex-1 justify-center gap-3 items-center">
                            <NavLinks />
                        </nav>

                        <button onClick={() => setMenuOpen(v => !v)} aria-expanded={menuOpen} aria-label="Toggle menu" className="md:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={menuOpen ? "M6 18L18 6M6 6l12 12" : "M4 6h16M4 12h16M4 18h16"} />
                            </svg>
                        </button>

                        <div className="ml-auto flex items-center gap-4">
                            {auth.user ? (
                                <div className="flex items-center gap-3">
                                    <NavLink to={`/user/${auth.user.id}`} title="Your profile" className="flex items-center gap-3 rounded-md p-1 hover:bg-slate-100">
                                        <div className="h-9 w-9 flex items-center justify-center rounded-full bg-slate-900 text-white text-sm font-semibold">
                                            {auth.user.name ? auth.user.name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'U'}
                                        </div>
                                        <div className="hidden sm:flex flex-col text-sm leading-tight">
                                            <span className="font-medium text-slate-900">{auth.user.name}</span>
                                            {auth.user.role === 'admin' && <span className="text-xs text-yellow-800">Admin</span>}
                                        </div>
                                    </NavLink>
                                    <button onClick={() => auth.logout()} className="ml-2 rounded-md bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-700 transition">Sign out</button>
                                </div>
                            ) : (
                                <div>
                                    <NavLink to="/login" className="rounded-md px-3 py-2 text-sm bg-slate-100 text-slate-700 hover:bg-slate-50">Sign in</NavLink>
                                </div>
                            )}
                        </div>
                    </div>

                    {menuOpen && (
                        <div className="md:hidden border-t border-slate-200 bg-white px-4 pb-4 pt-3 w-full">
                            <nav className="flex flex-col gap-2">
                                <NavLinks vertical onClick={() => setMenuOpen(false)} />
                            </nav>
                        </div>
                    )}
                </div>
            </header>
        )
    }

    return (
        <AuthProvider>
            <BrowserRouter>
                <div className="min-h-screen bg-slate-50">
                    <Header />

                    <main className="max-w-6xl mx-auto p-4">
                        <Routes>
                            <Route path="/" element={<Home />} />
                            <Route path="/login" element={<Login />} />
                            <Route path="/skills" element={<AllSkills />} />
                            {/* Home links here too; categories are shown on the skills page */}
                            <Route path="/categories" element={<Navigate to="/skills" replace />} />
                            <Route path="/my-skills" element={<MySkills />} />
                            <Route path="/my-team" element={<MyTeams />} />
                            {/* Static segments outrank :teamName, so "create" never reaches TeamPage (the server also blocks it as a team name) */}
                            <Route path="/my-team/create" element={<TeamCreate />} />
                            <Route path="/my-team/:teamName" element={<TeamPage />} />
                            {/* Static "create" outranks :id (ids are 8 characters, so never "create") */}
                            <Route path="/project/create" element={<ProjectCreate />} />
                            <Route path="/project/:id" element={<ProjectPage />} />
                            <Route path="/users" element={<Users />} />
                            <Route path="/projects" element={<Projects />} />
                            <Route path="/teams" element={<Teams />} />
                            <Route path="/user/:id" element={<UserProfile />} />
                            <Route path="/use_api" element={<ApiPage />} />
                            <Route path="/auth/github/callback" element={<GitHubCallback />} />
                        </Routes>
                    </main>
                </div>
            </BrowserRouter>
        </AuthProvider>
    )
}
