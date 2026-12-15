import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Auth from './screens/Auth.jsx'
import Library from './screens/Library.jsx'
import ComingSoon from './screens/ComingSoon.jsx'
import Shell from './components/Shell.jsx'

const TABS = ['library', 'ask', 'actions', 'evals']

function tabFromPath() {
  const t = window.location.pathname.replace(/^\//, '').split('/')[0]
  return TABS.includes(t) ? t : 'library'
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [tab, setTab] = useState(tabFromPath)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    const onPop = () => setTab(tabFromPath())
    window.addEventListener('popstate', onPop)
    return () => {
      sub.subscription.unsubscribe()
      window.removeEventListener('popstate', onPop)
    }
  }, [])

  const go = (t) => {
    if (t === tab) return
    window.history.pushState({}, '', '/' + t)
    setTab(t)
    window.scrollTo({ top: 0 })
  }

  if (session === undefined) {
    return <div className="boot" aria-label="Loading"><span className="boot-dot" /></div>
  }
  if (!session) return <Auth />

  const user = session.user
  return (
    <Shell tab={tab} go={go} user={user}>
      {tab === 'library' && <Library user={user} />}
      {tab === 'ask' && <ComingSoon scene="02" title="Ask" phase="Phase 3" line="Chat with your documents. Every answer cites the document and page." />}
      {tab === 'actions' && <ComingSoon scene="03" title="Actions" phase="Phase 4" line="Tasks, email drafts and tickets that wait for your approval, with a full action log." />}
      {tab === 'evals' && <ComingSoon scene="04" title="Evals" phase="Phase 5" line="30 test questions scored automatically, with cost and response time per answer." />}
    </Shell>
  )
}
