'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import type { ActiveMacroRuntime } from '@/lib/macroRuntime'
import { ghostsAllowed, syncRule, useNoCountingGhosts } from '@/lib/syncThreads'
import type { ThreadInfo } from './AboutTab'
import GhostsPanel, { type GhostAccess } from './GhostsPanel'
import WideTabs from './WideTabs'

const MacrosPanel = dynamic(() => import('./MacrosPanel'), { ssr: false })
const PrefsEditor = dynamic(() => import('./PrefsEditor'), { ssr: false })

type Section = 'macros' | 'ghosts' | 'prefs'

const LABEL: Record<Section, string> = { macros: 'Macros', ghosts: 'Ghosts', prefs: 'Prefs' }
const STORAGE_KEY = 'setupSection'

function ghostAccess(isLoggedIn: boolean, roles: string[] | undefined): GhostAccess {
  if (!isLoggedIn || !roles?.includes('counter') || roles.includes('banned')) return 'none'
  return roles.includes('muted') ? 'muted' : 'full'
}

function storedSection(): Section | null {
  if (typeof window === 'undefined') return null
  const v = window.localStorage.getItem(STORAGE_KEY)
  return v === 'macros' || v === 'ghosts' || v === 'prefs' ? v : null
}

interface SetupTabProps {
  threadUUID?: string
  threadEnabled?: boolean
  thread?: ThreadInfo
  isLoggedIn: boolean
  isReddit?: boolean
  userRoles?: string[]
  userUsername?: string
  onMacroRuntimeChange?: (runtime: ActiveMacroRuntime | null) => void
  macrosEnabled?: boolean
  onMacrosEnabledChange?: (enabled: boolean) => void
}

export default function SetupTab({
  threadUUID, threadEnabled, thread, isLoggedIn, isReddit, userRoles, userUsername,
  onMacroRuntimeChange, macrosEnabled, onMacrosEnabledChange,
}: SetupTabProps) {
  const noCountingGhosts = useNoCountingGhosts()
  const [chosen, setChosen] = useState<Section | null>(storedSection)

  const access = ghostAccess(isLoggedIn, userRoles)
  const sync = thread ? syncRule(thread.validationType, thread.allowDoublePosts, thread.name, noCountingGhosts) : null
  const ghosts = !!thread && !!sync && access !== 'none' && ghostsAllowed(thread.validationType, thread.allowDoublePosts, thread.name)
  const macros = !isReddit && !!threadUUID

  const sections: Section[] = [...(macros ? ['macros' as const] : []), ...(ghosts ? ['ghosts' as const] : []), 'prefs']
  const section = chosen && sections.includes(chosen) ? chosen : sections[0]

  const choose = (s: Section) => {
    setChosen(s)
    window.localStorage.setItem(STORAGE_KEY, s)
  }

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', padding: sections.length > 1 ? '0 0 12px' : '12px 0' }}>
      {sections.length > 1 && (
        <div style={{ flex: 'none', marginBottom: 12 }}>
          <WideTabs options={sections.map(s => ({ value: s, label: LABEL[s] }))} value={section} onChange={choose} />
        </div>
      )}
      <div style={{ padding: '0 16px', ...(section === 'macros' ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : { flex: 'none' }) }}>
        {section === 'macros' && threadUUID && (
          <MacrosPanel threadUUID={threadUUID} isLoggedIn={isLoggedIn} macrosEnabled={macrosEnabled} onMacrosEnabledChange={onMacrosEnabledChange} onRuntimeChange={onMacroRuntimeChange} />
        )}
        {section === 'ghosts' && thread && sync && (
          <GhostsPanel runners={sync.rotation - 1} threadName={thread.name} access={access} username={userUsername} />
        )}
        {section === 'prefs' && <PrefsEditor scope="thread" threadUUID={threadUUID} threadEnabled={threadEnabled} />}
      </div>
    </div>
  )
}
