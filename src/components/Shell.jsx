import { supabase } from '../lib/supabase'

const NAV = [
  { id: 'library', label: 'Library', icon: 'M4 5h4v14H4zM10 5h4v14h-4zM16.5 5.6l3.8-1 3 13.6-3.8 1z' },
  { id: 'ask', label: 'Ask', icon: 'M4 5h16v11H9l-5 4z' },
  { id: 'actions', label: 'Actions', icon: 'M5 12l4 4 10-10' },
  { id: 'evals', label: 'Evals', icon: 'M5 19V11M12 19V5M19 19v-6' },
]

function Icon({ d }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function Shell({ tab, go, user, children }) {
  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => go('library')} aria-label="Continuity home">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Continuity</span>
          <span className="brand-tag">AI Knowledge Assistant</span>
        </button>
        <nav className="topnav" aria-label="Main">
          {NAV.map((n) => (
            <button key={n.id} className={'topnav-item' + (tab === n.id ? ' is-active' : '')}
              aria-current={tab === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="userbox">
          <span className="user-email" title={user.email}>{user.email}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </header>

      <main className="stage">{children}</main>

      <nav className="tabbar" aria-label="Main">
        {NAV.map((n) => (
          <button key={n.id} className={'tab' + (tab === n.id ? ' is-active' : '')}
            aria-current={tab === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
            <Icon d={n.icon} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
