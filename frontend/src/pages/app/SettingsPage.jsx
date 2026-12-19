import { LANGUAGES, languageName } from '../../lib/languages.js'
import ApiKeysPage from '../public/ApiKeysPage'
import {UsagePanel} from './UsagePage'
import './workspaceSettings.css'
import { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react'
import { useNavigate, Link, useLocation } from 'react-router-dom'
import useSettingsStore from '../../stores/settingsStore.js'
import {
  Search, X, User, Shield, CreditCard, Zap, Plug, Settings2,
  Moon, Sun, Monitor, ChevronLeft, Check, Bell, Volume2,
  Type, Palette, Save, Camera, AlertCircle, Code2, Copy, Activity,
  Gift, Users, Terminal
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { useQuery } from '@tanstack/react-query'
import api from '../../lib/api.js'
import { useAuthStore } from '../../stores/authStore.js'
import InviteFriendsModal from '../../components/invite/InviteFriendsModal.jsx'

// ─── Constants ───────────────────────────────────────────────────────────────

const TABS = [
  { id: 'general',      label: 'General',      icon: Settings2  },
  { id: 'account',      label: 'Account',       icon: User       },
  { id: 'privacy',      label: 'Privacy',       icon: Shield     },
  { id: 'billing',      label: 'Billing',       icon: CreditCard },
  { id: 'capabilities', label: 'Capabilities',  icon: Zap        },
  { id: 'connectors',   label: 'Connectors',    icon: Plug       },
  { id: 'usage',        label: 'Usage Stats',   icon: Activity   },
  { id: 'api-keys',     label: 'API Keys',      icon: Code2      },
  { id: 'extensions',   label: 'Extensions',    icon: Plug       },
  { id: 'invite',       label: 'Invite Friends', icon: Gift      },
]

const VOICES = ['Sahadeva (Gemini Flash)', 'Sahadeva Pro (Gemini Pro)', 'Vayu (Mistral Large)']
const FONTS  = ['Inter', 'Instrument Serif', 'JetBrains Mono']

// ─── Utility components ───────────────────────────────────────────────────────

function SectionHeading({ children }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted mb-4 pt-2">
      {children}
    </h3>
  )
}

const RowLabel = createContext(undefined)
const descriptions={
  general:'Name, appearance, chat font, language, voice and notifications',
  account:'Sign-in details, password and account deletion',
  privacy:'Chat history, personalization and data exports',
  billing:'Your current plan and subscription',
  capabilities:'Tools and features for your assistant',
  connectors:'Model providers, service status and developer access',
  usage:'Replies, token counts and model activity',
  'api-keys':'Create and revoke developer keys',
  extensions:'Tools for desktop, browsers and code editors',
  invite:'Share your referral link and invite friends',
}
function FieldRow({ label, hint, children }) {
  return (
    <div className="cv-setting-row flex items-start justify-between gap-6 py-4 border-b border-border-subtle last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground-primary">{label}</p>
        {hint && <p className="text-xs text-foreground-muted mt-0.5">{hint}</p>}
      </div>
      <div className="flex-shrink-0"><RowLabel.Provider value={label}>{children}</RowLabel.Provider></div>
    </div>
  )
}

function Toggle({ checked, onChange, disabled = false }) {
  return (
    <button
      role="switch"
      disabled={disabled}
      aria-label={useContext(RowLabel)}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative w-10 h-5.5 rounded-full transition-colors duration-200 focus:outline-none ${
        checked ? 'bg-accent' : 'bg-background-tertiary'
      }`}
      style={{ height: '22px', width: '40px' }}
    >
      <motion.div
        className="absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow-sm"
        animate={{ x: checked ? 18 : 0 }}
        transition={{ type: 'spring', stiffness: 500, damping: 40 }}
        style={{ width: '18px', height: '18px' }}
      />
    </button>
  )
}

function ThemePills({ value, onChange }) {
  const opts = [
    { id: 'system', label: 'System', icon: Monitor },
    { id: 'light',  label: 'Light',  icon: Sun     },
    { id: 'dark',   label: 'Dark',   icon: Moon    },
  ]
  return (
    <div className="flex items-center rounded-xl overflow-hidden border border-border-subtle" style={{ background: 'var(--bg-tertiary)' }}>
      {opts.map(opt => (
        <button
          key={opt.id}
          aria-pressed={value===opt.id}
          onClick={() => onChange(opt.id)}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
            value === opt.id
              ? 'text-foreground-primary bg-background-elevated shadow-sm'
              : 'text-foreground-muted hover:text-foreground-secondary'
          }`}
        >
          <opt.icon className="w-3.5 h-3.5" />
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function SpeedPills({ value, onChange }) {
  const opts = ['Slow', 'Normal', 'Fast']
  return (
    <div className="flex items-center rounded-xl overflow-hidden border border-border-subtle" style={{ background: 'var(--bg-tertiary)' }}>
      {opts.map(opt => (
        <button
          key={opt}
          aria-pressed={value===opt}
          onClick={() => onChange(opt)}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${
            value === opt
              ? 'text-foreground-primary bg-background-elevated shadow-sm'
              : 'text-foreground-muted hover:text-foreground-secondary'
          }`}
        >
          {opt}
        </button>
      ))}
    </div>
  )
}

function SelectInput({ value, onChange, options, labels, className = '' }) {
  return (
    <select
      aria-label={useContext(RowLabel)}
      value={value}
      onChange={e => onChange(e.target.value)}
      className={`text-sm text-foreground-primary bg-background-tertiary border border-border-subtle rounded-xl px-3 py-2 focus:outline-none focus:border-accent transition-colors appearance-none pr-8 ${className}`}
      style={{
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%237A7A7A' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 10px center',
      }}
    >
      {options.map(opt => (
        <option key={opt} value={opt}>{labels ? languageName(opt) : opt}</option>
      ))}
    </select>
  )
}

function TextInput({ value, onChange, placeholder, className = '' }) {
  return (
    <input
      aria-label={useContext(RowLabel)}
      type="text"
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-full text-sm text-foreground-primary bg-background-tertiary border border-border-subtle rounded-xl px-4 py-2.5 focus:outline-none focus:border-accent transition-colors placeholder:text-foreground-muted ${className}`}
    />
  )
}

function TextareaInput({ value, onChange, placeholder, rows = 4 }) {
  return (
    <textarea
      aria-label={useContext(RowLabel)}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className="w-full text-sm text-foreground-primary bg-background-tertiary border border-border-subtle rounded-xl px-4 py-3 focus:outline-none focus:border-accent transition-colors placeholder:text-foreground-muted resize-none leading-relaxed"
    />
  )
}

// ─── Avatar ───────────────────────────────────────────────────────────────────

function AvatarSection({ name, avatarUrl, onUpdate }) {
  const initials = name
    ? name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : 'U'

  const handleFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      const img = new Image()
      img.onload = () => {
        // Compress avatar using Canvas to 128x128
        const canvas = document.createElement('canvas')
        canvas.width = 128
        canvas.height = 128
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, 128, 128)
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.7)
        onUpdate('avatar_url', compressedBase64)
      }
      img.src = event.target.result
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="flex items-center gap-4 py-4 border-b border-border-subtle">
      <div className="relative group">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={name || 'Avatar'}
            className="w-16 h-16 rounded-full object-cover border border-border-subtle"
          />
        ) : (
          <div
            className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold font-sans"
            style={{ background: 'rgba(217,119,87,0.15)', color: '#D97757' }}
          >
            {initials}
          </div>
        )}
        <label className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer">
          <Camera className="w-5 h-5 text-white" />
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
        </label>
      </div>
      <div>
        <p className="text-sm font-medium text-foreground-primary">{name || 'Your Name'}</p>
        <p className="text-xs text-foreground-muted mt-0.5">Click avatar to upload photo</p>
      </div>
    </div>
  )
}

// ─── Tab content panels ───────────────────────────────────────────────────────

function GeneralTab({ settings, onUpdate }) {
  return (
    <div className="space-y-0">
      <SectionHeading>Profile</SectionHeading>

      <AvatarSection name={settings.full_name} avatarUrl={settings.avatar_url} onUpdate={onUpdate} />

      <FieldRow label="Full name" hint="Your display name across Codeva">
        <TextInput
          value={settings.full_name}
          onChange={v => onUpdate('full_name', v)}
          placeholder="Jane Smith"
          className="w-52"
        />
      </FieldRow>

      <FieldRow label="What should Codeva call you?" hint="Used in responses to feel more personal">
        <TextInput
          value={settings.nickname}
          onChange={v => onUpdate('nickname', v)}
          placeholder="e.g. Jane"
          className="w-52"
        />
      </FieldRow>

      <FieldRow label="Custom instructions" hint="Tell Codeva how to respond to you by default">
        <div className="w-64">
          <TextareaInput
            value={settings.instructions}
            onChange={v => onUpdate('instructions', v)}
            placeholder="I prefer concise answers. I'm a software engineer working in TypeScript..."
            rows={4}
          />
        </div>
      </FieldRow>

      <SectionHeading>Preferences</SectionHeading>

      <FieldRow label="Appearance" hint="Controls the color scheme of the interface">
        <ThemePills value={settings.theme} onChange={v => onUpdate('theme', v)} />
      </FieldRow>

      <FieldRow label="Chat font" hint="Font used in the message view">
        <SelectInput
          value={settings.chat_font}
          onChange={v => onUpdate('chat_font', v)}
          options={FONTS}
        />
      </FieldRow>

      <FieldRow label="Language" hint="Language for AI responses and voice recognition">
        <SelectInput
          value={settings.language || 'EN'}
          onChange={v => onUpdate('language', v)}
          options={LANGUAGES.map(l=>l.code)} labels
        />
      </FieldRow>

      <FieldRow label="Voice" hint="Default text-to-speech voice">
        <SelectInput
          value={settings.voice}
          onChange={v => onUpdate('voice', v)}
          options={VOICES}
        />
      </FieldRow>

      <FieldRow label="Voice speed">
        <SpeedPills value={settings.voice_speed} onChange={v => onUpdate('voice_speed', v)} />
      </FieldRow>

      <SectionHeading>Notifications</SectionHeading>

      <FieldRow label="Response completions" hint="Notify me when a long response finishes">
        <Toggle checked={settings.notify_completions} onChange={v => onUpdate('notify_completions', v)} />
      </FieldRow>

      <FieldRow label="Dispatch messages" hint="Receive weekly tips and feature highlights">
        <Toggle checked={settings.notify_dispatch} onChange={v => onUpdate('notify_dispatch', v)} />
      </FieldRow>
    </div>
  )
}

function AccountTab({ settings, onUpdate, onChangePassword, onDeleteAccount }) {
  return (
    <div>
      <SectionHeading>Account</SectionHeading>
      <FieldRow label="Email address" hint="Your sign-in email">
        <span className="text-sm">{settings.email || 'Unavailable'}</span>
      </FieldRow>
      <FieldRow label="Organizations" hint="View your teams and respond to invitations">
        <Link className="text-accent" to="/app/org">Manage teams →</Link>
      </FieldRow>
      <FieldRow label="Codic desktop" hint="Manage linked devices and pending sign-ins">
        <Link className="text-accent" to="/codic/account">Codic account →</Link>
      </FieldRow>
      <FieldRow label="Password" hint="Change your account password">
        <button
          onClick={onChangePassword}
          className="text-sm font-medium text-accent hover:text-accent-light transition-colors cursor-pointer"
        >
          Change password →
        </button>
      </FieldRow>
      <FieldRow label="Delete account" hint="Remove your login and saved chats. Manage any paid subscriptions before deleting.">
        <button
          onClick={onDeleteAccount}
          className="text-sm font-medium text-red-500 hover:text-red-400 transition-colors cursor-pointer"
        >
          Delete account
        </button>
      </FieldRow>
    </div>
  )
}

function PrivacyTab({ settings, onUpdate, onDownloadData, saving }) {
  return (
    <div>
      <SectionHeading>Privacy</SectionHeading>
      <FieldRow label="Share usage data" hint="Help improve Codeva with anonymous usage analytics">
        <Toggle checked={settings.share_usage || false} onChange={v => onUpdate('share_usage', v)} />
      </FieldRow>
      <FieldRow label="Personalized ads" hint="Allow Codeva to show relevant promotions">
        <Toggle checked={settings.personalized_ads || false} onChange={v => onUpdate('personalized_ads', v)} />
      </FieldRow>
      <FieldRow label="Save new web chats by default" hint="Turn this off to start new web chats in Incognito Mode. Existing chats stay saved.">
        <Toggle checked={settings.save_history ?? true} disabled={saving} onChange={v => onUpdate('save_history', v)} />
      </FieldRow>
      <FieldRow label="Export settings and chat list" hint="Includes current settings and a list of unarchived chats. Messages are excluded.">
        <button
          onClick={onDownloadData}
          className="text-sm font-medium text-accent hover:text-accent-light transition-colors cursor-pointer"
        >
          Download JSON
        </button>
      </FieldRow>
    </div>
  )
}

function BillingTab({ onManageBilling }) {
  const { user } = useAuthStore()
  const location = useLocation()
  const navigate = useNavigate()
  const afterCheckout = new URLSearchParams(location.search).get('success') === 'true'
  const { data: userPlan, isError, refetch } = useQuery({
    queryKey: ['billing-plan', user?.id],
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/auth/me/stats', { signal })
      if (!data?.plan) throw new Error('Plan unavailable')
      return String(data.plan).toLowerCase()
    },
    gcTime: 0,
    retry: false,
    refetchInterval: ({ state }) => afterCheckout && state.data === 'free' &&
      state.dataUpdateCount + state.errorUpdateCount < 11 ? 2000 : false,
  })
  useEffect(() => {
    if (afterCheckout && userPlan && userPlan !== 'free') navigate(location.pathname, { replace: true })
  }, [afterCheckout, userPlan, location.pathname, navigate])

  if (isError) return <p role="alert">Could not load your plan. <button className="text-accent" onClick={() => refetch()}>Try again</button></p>
  if (!userPlan) return <p role="status">Loading your plan…</p>
  const planDisplay = userPlan === 'free' ? 'Free Plan' : `${userPlan.charAt(0).toUpperCase() + userPlan.slice(1)} Plan`;
  return (
    <div>
      <SectionHeading>Plan</SectionHeading>
      <div
        className="rounded-2xl border border-border-subtle p-5 mb-6"
        style={{ background: 'var(--bg-secondary)' }}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-base font-semibold text-foreground-primary">{planDisplay}</span>
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(217,119,87,0.15)', color: '#D97757' }}
              >
                CURRENT
              </span>
            </div>
            <p className="text-sm text-foreground-muted">
              {userPlan === 'free' ? '50 messages/hour · Basic models · Gemini Flash TTS' : 'Premium features unlocked'}
            </p>
          </div>
          <span className="text-xl font-bold text-foreground-primary">{userPlan === 'free' ? '$0' : ''}</span>
        </div>
      </div>

      {userPlan === 'free' && (afterCheckout
        ? <p className="text-sm mt-3" role="status">Waiting for your subscription to update. <button className="text-accent" onClick={() => refetch()}>Refresh plan</button></p>
        : <Link to="/upgrade?plan=pro" className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-accent text-white hover:bg-accent-hover">
            <Zap className="w-4 h-4" />
            Compare plans and pricing
          </Link>
      )}

      <button
        onClick={onManageBilling}
        className="w-full mt-4 px-5 py-2.5 rounded-xl text-sm font-medium text-foreground-secondary border border-border-subtle hover:bg-white/[0.04] transition-colors"
      >
        Manage billing &amp; invoices
      </button>
    </div>
  )
}

function CapabilitiesTab({ settings, onUpdate }) {
  const capabilities = [
    { key: 'code_execution', label: 'Code execution', hint: 'Run code snippets in a sandboxed environment' },
    { key: 'web_search',     label: 'Web search',     hint: 'Allow Codeva to search the internet' },
    { key: 'image_gen',      label: 'Image generation', hint: 'Generate images from text descriptions' },
    { key: 'council_mode',   label: 'Council Mode',   hint: 'Enable multi-model debate on your queries' },
    { key: 'voice_input',    label: 'Voice input',    hint: 'Use your microphone for voice-to-text' },
    { key: 'memory',         label: 'Memory',         hint: 'Let Codeva remember facts about you' },
  ]
  return (
    <div>
      <SectionHeading>Capabilities</SectionHeading>
      {capabilities.map(cap => (
        <FieldRow key={cap.key} label={cap.label} hint={cap.hint}>
          <Toggle
            checked={settings[cap.key] ?? false}
            onChange={v => onUpdate(cap.key, v)}
          />
        </FieldRow>
      ))}
    </div>
  )
}

function ConnectorsTab() {
  return (
    <div>
      <SectionHeading>Model providers</SectionHeading>
      <FieldRow label="Service status" hint="See which providers are configured for Codeva and check their availability.">
        <Link className="text-accent" to="/status#providers">Provider directory →</Link>
      </FieldRow>
      <FieldRow label="Available models" hint="Compare models and choose one for a chat.">
        <Link className="text-accent" to="/models">Browse models →</Link>
      </FieldRow>
      <FieldRow label="Developer access" hint="Manage Codeva API keys for your own integrations.">
        <Link className="text-accent" to="/settings/api-keys">Manage keys →</Link>
      </FieldRow>
    </div>
  )
}

function InviteTab({ onOpenModal }) {
  const [copied, setCopied] = useState(false)

  const { data } = useQuery({
    queryKey: ['inviteStats'],
    queryFn: async () => {
      const [listRes, statsRes] = await Promise.all([
        api.get('/invite/list'),
        api.get('/invite/stats')
      ])
      const invites = listRes.data || []
      const inviteCode = invites.length > 0 ? invites[0].invite_code : ''
      const link = inviteCode 
        ? `${window.location.origin}/auth/signup?invite=${inviteCode}`
        : `${window.location.origin}/auth/signup`
      return {
        referralLink: link,
        stats: statsRes.data || { totalSent: 0, totalAccepted: 0 }
      }
    }
  })

  const referralLink = data?.referralLink || ''
  const stats = data?.stats || { totalSent: 0, totalAccepted: 0 }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(referralLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-foreground-muted leading-relaxed">
        Invite your friends to Codeva. When they sign up using your referral link, they'll get immediate access to all 50+ free models, and you'll receive priority token processing speeds!
      </p>

      <div className="p-5 rounded-2xl border border-border-subtle bg-background-secondary space-y-4">
        <div className="flex items-center gap-3">
          <Gift className="w-5 h-5 text-accent" />
          <span className="text-sm font-bold text-foreground-primary">Referral Link</span>
        </div>
        
        <div className="flex items-center gap-2 p-2 rounded-xl bg-background-tertiary border border-border-subtle">
          <span className="flex-1 text-xs text-foreground-muted px-2 truncate select-all">
            {referralLink || `${window.location.origin}/auth/signup`}
          </span>
          <button
            onClick={handleCopyLink}
            className="p-2 rounded-lg bg-background-elevated hover:bg-white/5 text-foreground-muted hover:text-foreground-primary transition-all flex items-center justify-center cursor-pointer"
            title="Copy referral link"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-background-secondary border border-border-subtle text-center">
          <div className="text-2xl font-bold text-foreground-primary">{stats.totalSent}</div>
          <div className="text-[10px] text-foreground-muted font-semibold uppercase tracking-wider mt-1">Invites Sent</div>
        </div>
        <div className="p-4 rounded-xl bg-background-secondary border border-border-subtle text-center">
          <div className="text-2xl font-bold text-accent">{stats.totalAccepted}</div>
          <div className="text-[10px] text-foreground-muted font-semibold uppercase tracking-wider mt-1">Accepted Invites</div>
        </div>
      </div>

      <button
        onClick={onOpenModal}
        className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-white transition-all cursor-pointer bg-accent hover:bg-accent-hover"
      >
        <Users className="w-4 h-4" />
        Open Invite Manager
      </button>
    </div>
  )
}

function ExtensionsTab() {
  return (
    <div className="space-y-6">
      <SectionHeading>Apps &amp; Extensions</SectionHeading>
      <p className="text-sm text-foreground-muted mb-4 leading-relaxed">
        Integrate Codeva seamlessly into your workflow with our official apps and extensions.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Desktop App */}
        <div className="p-5 rounded-2xl border border-border-subtle bg-background-secondary flex flex-col items-start text-left">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange- to-orange- flex items-center justify-center mb-4">
            <Monitor className="w-5 h-5 text-white" />
          </div>
          <h4 className="text-sm font-semibold text-foreground-primary mb-1">Codeva Desktop</h4>
          <p className="text-xs text-foreground-muted mb-4 flex-1">
            The full power of Codeva right on your desktop with global shortcuts and local file access.
          </p>
          <Link to="/downloads" className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium transition-colors border border-border-subtle text-foreground-primary">
            Download App
          </Link>
        </div>

        {/* VS Code */}
        <div className="p-5 rounded-2xl border border-border-subtle bg-background-secondary flex flex-col items-start text-left">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center mb-4">
            <Code2 className="w-5 h-5 text-white" />
          </div>
          <h4 className="text-sm font-semibold text-foreground-primary mb-1">VS Code Extension</h4>
          <p className="text-xs text-foreground-muted mb-4 flex-1">
            Agentic AI coding assistant directly in your editor. Read files, write code, run commands.
          </p>
          <Link to="/docs/vscode-extension" className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium transition-colors border border-border-subtle text-foreground-primary">
            View Documentation
          </Link>
        </div>

        {/* Chrome Extension */}
        <div className="p-5 rounded-2xl border border-border-subtle bg-background-secondary flex flex-col items-start text-left">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-500 to-orange-500 flex items-center justify-center mb-4">
            <Plug className="w-5 h-5 text-white" />
          </div>
          <h4 className="text-sm font-semibold text-foreground-primary mb-1">Chrome Extension</h4>
          <p className="text-xs text-foreground-muted mb-4 flex-1">
            Summarize pages, extract data, and chat with Codeva from any tab in your browser.
          </p>
          <Link to="/chrome-extension" className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium transition-colors border border-border-subtle text-foreground-primary">
            Get Extension
          </Link>
        </div>

        {/* CLI */}
        <div className="p-5 rounded-2xl border border-border-subtle bg-background-secondary flex flex-col items-start text-left">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-emerald-500 flex items-center justify-center mb-4">
            <Terminal className="w-5 h-5 text-white" />
          </div>
          <h4 className="text-sm font-semibold text-foreground-primary mb-1">Codeva CLI</h4>
          <p className="text-xs text-foreground-muted mb-4 flex-1">
            Terminal-native agent that operates your computer, manages git, and runs complex tasks.
          </p>
          <div className="flex flex-col gap-2 w-full">
            <code className="text-xs bg-black/30 px-3 py-2 rounded text-green-400 select-all border border-border-subtle">
              npm install -g @codeva_chat/cli
            </code>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main SettingsPage ────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = {
  full_name: '',
  nickname: '',
  email: '',
  avatar_url: '',
  instructions: '',
  theme: 'dark',
  chat_font: 'Inter',
  voice: 'Sahadeva (Gemini Flash)',
  voice_speed: 'Normal',
  notify_completions: true,
  notify_dispatch: false,
  two_factor: false,
  share_usage: false,
  personalized_ads: false,
  save_history: true,
  code_execution: true,
  web_search: false,
  image_gen: false,
  council_mode: true,
  voice_input: true,
  memory: false,
}

export default function SettingsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [query,setQuery]=useState('')
  const visibleTabs=TABS.filter(tab=>(tab.label+' '+descriptions[tab.id]).toLowerCase().includes(query.trim().toLowerCase()))
  const [activeTab, setActiveTab] = useState('general')
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [loadState, setLoadState] = useState('loading')
  const [historyError, setHistoryError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState(null)
  const [showInviteModal, setShowInviteModal] = useState(false)
  useEffect(() => {
    const path = location.pathname
    // Map the URL's last segment → tab id. Handles every tab (account,
    // connectors, usage, capabilities, …) so none render a blank screen.
    const seg = path.replace(/\/+$/, '').split('/').pop() || ''
    const aliases = { security: 'privacy', privacy: 'privacy', personas: 'capabilities' }
    const known = new Set(TABS.map(t => t.id))
    if (path === '/settings' || seg === 'settings' || seg === '') {
      setActiveTab('general')
    } else if (aliases[seg]) {
      setActiveTab(aliases[seg])
    } else if (known.has(seg)) {
      setActiveTab(seg)
    } else {
      setActiveTab('general')
    }
  }, [location.pathname])

  const handleTabChange = (tabId) => {
    setQuery('')
    window.scrollTo(0,0)
    if (tabId === 'general') navigate('/settings')
    else if (tabId === 'privacy') navigate('/settings/security')
    else if (tabId === 'capabilities') navigate('/settings/personas')
    else navigate(`/settings/${tabId}`)
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchSettings(controller.signal)
    return () => controller.abort()
  }, [])

  const toBackendSettings = (frontendSettings) => {
    const mapped = {};
    if (frontendSettings.full_name !== undefined) mapped.display_name = frontendSettings.full_name;
    if (frontendSettings.language !== undefined) mapped.language = frontendSettings.language.toLowerCase()
    if (frontendSettings.nickname !== undefined) mapped.nickname = frontendSettings.nickname;
    if (frontendSettings.avatar_url !== undefined) mapped.avatar_url = frontendSettings.avatar_url;
    if (frontendSettings.instructions !== undefined) mapped.custom_instructions = frontendSettings.instructions;
    if (frontendSettings.theme !== undefined) mapped.appearance = frontendSettings.theme.toLowerCase();
    if (frontendSettings.chat_font !== undefined) {
      const f = frontendSettings.chat_font.toLowerCase();
      mapped.chat_font = f === 'instrument serif' ? 'serif' : f === 'jetbrains mono' ? 'mono' : 'inter';
    }
    if (frontendSettings.voice !== undefined) {
      const voiceMap = {
        'Sahadeva (Gemini Flash)': 'gemini_flash',
        'Sahadeva Pro (Gemini Pro)': 'gemini_pro',
        'Vayu (Mistral Large)': 'mistral_large',
        'sol': 'gemini_flash',
        'cove': 'gemini_pro',
        'breeze': 'gemini_flash',
        'orion': 'gemini_pro',
        'echo': 'mistral_large',
        'gemini': 'gemini_flash'
      };
      mapped.voice = voiceMap[frontendSettings.voice] || frontendSettings.voice.toLowerCase();
    }
    if (frontendSettings.voice_speed !== undefined) mapped.voice_speed = frontendSettings.voice_speed.toLowerCase();
    
    if (frontendSettings.web_search !== undefined) mapped.web_search_enabled = frontendSettings.web_search;
    if (frontendSettings.code_execution !== undefined) mapped.code_execution_enabled = frontendSettings.code_execution;
    if (frontendSettings.image_gen !== undefined) mapped.image_generation_enabled = frontendSettings.image_gen;
    if (frontendSettings.memory !== undefined) mapped.memory_enabled = frontendSettings.memory;
    
    if (frontendSettings.notify_completions !== undefined) mapped.notifications_responses = frontendSettings.notify_completions;
    if (frontendSettings.notify_dispatch !== undefined) mapped.notifications_dispatch = frontendSettings.notify_dispatch;

    if (frontendSettings.two_factor !== undefined) mapped.two_factor = frontendSettings.two_factor;
    if (frontendSettings.share_usage !== undefined) mapped.share_usage = frontendSettings.share_usage;
    if (frontendSettings.personalized_ads !== undefined) mapped.personalized_ads = frontendSettings.personalized_ads;
    if (frontendSettings.save_history !== undefined) mapped.save_history = frontendSettings.save_history;
    if (frontendSettings.voice_input !== undefined) mapped.voice_input = frontendSettings.voice_input;
    if (frontendSettings.council_mode !== undefined) mapped.council_mode_enabled = frontendSettings.council_mode;
    
    return mapped;
  }

  const toFrontendSettings = (backendSettings) => {
    const mapped = {};
    if (backendSettings.display_name !== undefined) mapped.full_name = backendSettings.display_name;
    if (backendSettings.language) mapped.language = backendSettings.language.toUpperCase()
    if (backendSettings.nickname !== undefined) mapped.nickname = backendSettings.nickname;
    if (backendSettings.avatar_url !== undefined) mapped.avatar_url = backendSettings.avatar_url;
    if (backendSettings.custom_instructions !== undefined) mapped.instructions = backendSettings.custom_instructions;
    if (backendSettings.appearance !== undefined) {
      const v = String(backendSettings.appearance).toLowerCase()
      // Preserve 'dark' as the default, only change if explicitly set
      mapped.theme = v === 'light' || v === 'system' ? v : 'dark'
    }
    if (backendSettings.chat_font !== undefined) {
      const v = backendSettings.chat_font;
      const fontMap = { inter: 'Inter', serif: 'Instrument Serif', mono: 'JetBrains Mono' };
      mapped.chat_font = fontMap[v] || (v.charAt(0).toUpperCase() + v.slice(1));
    }
    if (backendSettings.voice !== undefined) {
      const v = backendSettings.voice;
      const voiceRevMap = {
        'gemini_flash': 'Sahadeva (Gemini Flash)',
        'gemini_pro': 'Sahadeva Pro (Gemini Pro)',
        'mistral_large': 'Vayu (Mistral Large)',
        'sol': 'Sahadeva (Gemini Flash)',
        'cove': 'Sahadeva Pro (Gemini Pro)',
        'breeze': 'Sahadeva (Gemini Flash)',
        'orion': 'Sahadeva Pro (Gemini Pro)',
        'echo': 'Vayu (Mistral Large)',
        'gemini': 'Sahadeva (Gemini Flash)'
      };
      mapped.voice = voiceRevMap[v] || 'Sahadeva (Gemini Flash)';
    }
    if (backendSettings.voice_speed !== undefined) {
      const v = backendSettings.voice_speed;
      mapped.voice_speed = v.charAt(0).toUpperCase() + v.slice(1);
    }
    
    if (backendSettings.web_search_enabled !== undefined) mapped.web_search = backendSettings.web_search_enabled;
    if (backendSettings.code_execution_enabled !== undefined) mapped.code_execution = backendSettings.code_execution_enabled;
    if (backendSettings.image_generation_enabled !== undefined) mapped.image_gen = backendSettings.image_generation_enabled;
    if (backendSettings.memory_enabled !== undefined) mapped.memory = backendSettings.memory_enabled;
    
    if (backendSettings.notifications_responses !== undefined) mapped.notify_completions = backendSettings.notifications_responses;
    if (backendSettings.notifications_dispatch !== undefined) mapped.notify_dispatch = backendSettings.notifications_dispatch;

    if (backendSettings.two_factor !== undefined) mapped.two_factor = backendSettings.two_factor;
    if (backendSettings.share_usage !== undefined) mapped.share_usage = backendSettings.share_usage;
    if (backendSettings.personalized_ads !== undefined) mapped.personalized_ads = backendSettings.personalized_ads;
    if (backendSettings.save_history !== undefined) mapped.save_history = backendSettings.save_history;
    if (backendSettings.voice_input !== undefined) mapped.voice_input = backendSettings.voice_input;
    if (backendSettings.council_mode_enabled !== undefined) mapped.council_mode = backendSettings.council_mode_enabled;
    
    return mapped;
  }

  const fetchSettings = async (signal) => {
    setLoadState('loading')
    try {
      const { data } = await api.get('/settings', { signal })
      if (signal?.aborted) return
      const frontendForm = toFrontendSettings(data)
      if (!frontendForm.full_name) delete frontendForm.full_name
      setSettings(prev => ({ ...prev, ...frontendForm }))
      setLoadState('ready')
      if (data.display_name) {
        localStorage.setItem('user_name', data.display_name)
      }
    } catch {
      // Shared browser storage can contain preferences from a previous account.
      if (!signal?.aborted) setLoadState('failed')
    }
  }

  const { user } = useAuthStore()

  useEffect(() => {
    if (user?.email) {
      setSettings(prev => ({ ...prev, email: user.email, full_name: prev.full_name || user.user_metadata?.name || '' }))
    }
  }, [user])

  useEffect(() => {
    if (loadState === 'ready') useSettingsStore.getState().setTheme(settings.theme, false)
  }, [settings.theme, loadState])

  useEffect(() => {
    if (loadState === 'ready') useSettingsStore.getState().setChatFont(settings.chat_font, false)
  }, [settings.chat_font, loadState])

  const pendingWrites = useRef(Promise.resolve())
  const saveTimer = useRef()
  useEffect(() => () => clearTimeout(saveTimer.current), [])
  const handleUpdate = useCallback(async (key, value) => {
    // A privacy preference only takes effect once the server confirms it.
    if (key === 'save_history') {
      setHistoryError(false)
    } else {
      setSettings(prev => ({ ...prev, [key]: value }))
      localStorage.setItem(`setting_${key}`, value)
    }
    if (key === 'full_name') {
      localStorage.setItem('user_name', value)
    }

    // Synchronize Voice & Voice Speed changes with local storage for useTTS
    if (key === 'voice') {
      localStorage.setItem('tts_voice', value.toLowerCase())
      useSettingsStore.getState().setVoice(value, false)
    } else if (key === 'voice_speed') {
      const speedMap = { slow: '0.85', normal: '1.0', fast: '1.25' }
      const floatStr = speedMap[value.toLowerCase()] || '1.0'
      localStorage.setItem('tts_speed', floatStr)
      useSettingsStore.getState().setVoiceSpeed(value, false)
    }

    // Sync language changes to global store
    if (key === 'language') {
      const code = value.toUpperCase()
      useSettingsStore.getState().setLanguage(code, languageName(code), false)
    }

    clearTimeout(saveTimer.current)
    setSaving(true)
    setSaved(false)
    setError(null)
    const patch = toBackendSettings({ [key]: value })
    const owner = useAuthStore.getState().user?.id
    const write = pendingWrites.current.then(() => {
      if (!owner || useAuthStore.getState().user?.id !== owner) throw new Error('Account changed')
      return api.patch('/settings', patch)
    })
    const settled = write.catch(() => {})
    pendingWrites.current = settled
    try {
      const response = await write
      if (key === 'save_history') {
        if (response.data?.save_history !== value) throw new Error('History setting not confirmed')
        setSettings(prev => ({ ...prev, save_history: value }))
      }
      if (pendingWrites.current !== settled) return
      setSaved(true)
      saveTimer.current = setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      if (key === 'save_history') {
        setHistoryError(true)
        return
      }
      if (pendingWrites.current !== settled) return
      setError("This change is saved locally. Account sync failed. Please try again.")
    } finally {
      if (pendingWrites.current === settled) setSaving(false)
    }
  }, [])

  const handleDownloadData = async () => {
    try {
      const { data: threadData } = await api.get('/chat')
      if (!Array.isArray(threadData?.threads)) throw new Error('Could not load the chat list.')
      const payload = {
        settings,
        threads: threadData.threads,
        export_date: new Date().toISOString()
      }
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(payload, null, 2))
      const downloadAnchor = document.createElement('a')
      downloadAnchor.setAttribute("href",     dataStr)
      downloadAnchor.setAttribute("download", `codeva_export_${new Date().toISOString().split('T')[0]}.json`)
      document.body.appendChild(downloadAnchor)
      downloadAnchor.click()
      downloadAnchor.remove()
    } catch (err) {
      alert('Failed to export data: ' + err.message)
    }
  }

  const handleDeleteAccount = async () => {
    if (!confirm('Permanently delete your account and saved chats? This cannot be undone.')) return
    if (prompt('Type DELETE to confirm account deletion.') !== 'DELETE') return
    try {
      await pendingWrites.current
      const {data} = await api.delete('/auth/delete-account')
      if (data?.success !== true) throw new Error('Deletion not confirmed')
    } catch {
      setError('Could not confirm deletion. Check your account status before retrying.')
      return
    }
    await useAuthStore.getState().signOut()
    navigate('/', {replace:true})
  }

  const handleChangePassword = () => navigate('/auth/forgot-password')

  const handleManageBilling = async () => {
    try {
      const { data } = await api.post('/stripe/portal', {})
      if (data?.url) window.location.href = data.url
    } catch (e) {
      alert(e?.response?.data?.error || 'Could not open billing portal.')
    }
  }

  const tabContent = {
    usage: <UsagePanel/>,
    general:      <GeneralTab      settings={settings} onUpdate={handleUpdate} />,
    account:      <AccountTab      settings={settings} onUpdate={handleUpdate} onChangePassword={handleChangePassword} onDeleteAccount={handleDeleteAccount} />,
    privacy:      <PrivacyTab      settings={settings} saving={saving} onUpdate={handleUpdate} onDownloadData={handleDownloadData} />,
    billing:      <BillingTab      onManageBilling={handleManageBilling} />,
    capabilities: <CapabilitiesTab settings={settings} onUpdate={handleUpdate} />,
    connectors:   <ConnectorsTab />,
    'api-keys':   <ApiKeysPage embedded/>,
    extensions:   <ExtensionsTab />,
    invite:       <InviteTab       onOpenModal={() => setShowInviteModal(true)} />,
  }

  return (
    <div
      className="cv-settings min-h-screen flex items-start justify-center py-10 px-4"
      style={{ background: 'var(--bg-primary)' }}
    >
      {/* Modal card */}
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="cv-settings-frame"
        style={{ background: 'var(--bg-elevated)', minHeight: '600px' }}
      >
        <div className="cv-settings-layout flex h-full min-h-[600px]">
          {/* Left sidebar nav */}
          <div
            className="cv-settings-menu w-52 flex-shrink-0 border-r border-border-subtle flex flex-col"
            style={{ background: 'var(--bg-secondary)' }}
          >
            {/* Header */}
            <div className="flex items-center gap-2.5 px-4 py-5 border-b border-border-subtle">
              <button
                aria-label="Back to chat"
                onClick={() => navigate('/chat')}
                className="p-1 rounded-lg text-foreground-muted hover:text-foreground-primary hover:bg-background-tertiary transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-foreground-primary">Settings</span>
            </div>

            <select aria-label="Settings section" value={activeTab} onChange={e=>handleTabChange(e.target.value)}>
              {TABS.map(tab=><option key={tab.id} value={tab.id}>{tab.label}</option>)}
            </select>
            {/* Nav items */}
            <nav aria-label="Settings categories">
              <label className="cv-preference-search"><Search size={16}/><input type="search" value={query} aria-label="Find settings" placeholder="Find settings" onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
                if(e.key==='Enter' && visibleTabs.length) handleTabChange(visibleTabs[0].id)
                if(e.key==='Escape') setQuery('')
              }}/></label>
              {!visibleTabs.length && <p role="status">No matching sections.</p>}
              {visibleTabs.map(tab => (
                <button
                  key={tab.id}
                  aria-current={activeTab===tab.id ? "page" : undefined}
                  onClick={() => handleTabChange(tab.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-left transition-colors ${
                    activeTab === tab.id
                      ? 'bg-background-tertiary text-foreground-primary'
                      : 'text-foreground-secondary hover:text-foreground-primary hover:bg-background-tertiary'
                  }`}
                >
                  <tab.icon className="w-4 h-4 flex-shrink-0" />
                  {tab.label}
                </button>
              ))}
            </nav>

            {/* Save status */}
            <div className="cv-save-status" role="status">
              <AnimatePresence>
                {saved && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-1.5 text-xs text-green-500 font-medium px-2 py-1"
                  >
                    <Check className="w-3 h-3" />
                    Saved
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right panel */}
          <div className="cv-settings-panel flex-1 min-w-0" aria-busy={saving}>
            <div className="p-8">
              {/* Tab heading */}
              <div className="cv-settings-heading">
                <div>
                  <Link to="/profile">Your profile ↗</Link>
                  <h1>{TABS.find(t => t.id === activeTab)?.label}</h1>
                  <p>{descriptions[activeTab]}</p>
                </div>
                {saving && (
                  <motion.div
                    className="w-4 h-4 rounded-full border-2 border-accent border-t-transparent"
                    animate={{ rotate: 360 }}
                    transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                  />
                )}
              </div>

              {/* Error */}
              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-2 px-4 py-3 rounded-xl mb-4 text-sm"
                    style={{ background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.2)', color: '#FCA5A5' }}
                  >
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {error}
                    <button aria-label="Dismiss error" onClick={() => setError(null)} className="ml-auto">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Tab content with slide animation */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  {activeTab === 'privacy' && historyError && (
                    <p role="alert" className="text-red-400 mb-4">Could not confirm the history preference. Please retry before starting a new chat.</p>
                  )}
                  {['general', 'privacy', 'capabilities'].includes(activeTab) && loadState !== 'ready'
                    ? loadState === 'failed'
                      ? <p role="alert">Could not load your preferences. <button className="text-accent" onClick={() => fetchSettings()}>Try again</button></p>
                      : <p role="status">Loading your preferences…</p>
                    : tabContent[activeTab]}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </motion.div>
      <InviteFriendsModal isOpen={showInviteModal} onClose={() => setShowInviteModal(false)} />
    </div>
  )
}
