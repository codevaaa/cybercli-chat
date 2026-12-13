import './workspaceSettings.css'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, Link, useLocation } from 'react-router-dom'
import useSettingsStore from '../../stores/settingsStore.js'
import {
  X, User, Shield, CreditCard, Zap, Plug, Settings2,
  Moon, Sun, Monitor, ChevronLeft, Check, Bell, Volume2,
  Type, Palette, Save, Camera, AlertCircle, Code2, Copy, Activity,
  Gift, Users, Terminal
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { Tooltip } from '../../components/ui/Tooltip.jsx'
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

function FieldRow({ label, hint, children }) {
  return (
    <div className="cv-setting-row flex items-start justify-between gap-6 py-4 border-b border-border-subtle last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground-primary">{label}</p>
        {hint && <p className="text-xs text-foreground-muted mt-0.5">{hint}</p>}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  )
}

function Toggle({ checked, onChange }) {
  return (
    <button
      role="switch"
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

function SelectInput({ value, onChange, options, className = '' }) {
  return (
    <select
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
        <option key={opt} value={opt}>{opt}</option>
      ))}
    </select>
  )
}

function TextInput({ value, onChange, placeholder, className = '' }) {
  return (
    <input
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
          options={['EN', 'FR', 'DE', 'HI', 'ES', 'IT', 'JA', 'KO', 'PT', 'ID', 'UR']}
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

function PrivacyTab({ settings, onUpdate, onDownloadData }) {
  return (
    <div>
      <SectionHeading>Privacy</SectionHeading>
      <FieldRow label="Share usage data" hint="Help improve Codeva with anonymous usage analytics">
        <Toggle checked={settings.share_usage || false} onChange={v => onUpdate('share_usage', v)} />
      </FieldRow>
      <FieldRow label="Personalized ads" hint="Allow Codeva to show relevant promotions">
        <Toggle checked={settings.personalized_ads || false} onChange={v => onUpdate('personalized_ads', v)} />
      </FieldRow>
      <FieldRow label="Conversation history" hint="Save your chats to improve future responses">
        <Toggle checked={settings.save_history ?? true} onChange={v => onUpdate('save_history', v)} />
      </FieldRow>
      <FieldRow label="Export data">
        <button
          onClick={onDownloadData}
          className="text-sm font-medium text-accent hover:text-accent-light transition-colors cursor-pointer"
        >
          Download my data
        </button>
      </FieldRow>
    </div>
  )
}

function BillingTab({ userPlan = 'free', onUpgrade, onManageBilling }) {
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

      <button
        onClick={() => onUpgrade('pro')}
        className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-white transition-all cursor-pointer"
        style={{ background: '#D97757' }}
        onMouseEnter={e => e.currentTarget.style.background = '#E8A590'}
        onMouseLeave={e => e.currentTarget.style.background = '#D97757'}
      >
        <Zap className="w-4 h-4" />
        Upgrade to Pro — $12/mo
      </button>

      <p className="text-xs text-center text-foreground-muted mt-3">
        Upgrade for 500 msg/hr, Council Mode, ElevenLabs voices & more.
      </p>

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
  const connectors = [
    { name: 'OpenRouter',   status: 'connected',    color: '#10B981' },
    { name: 'Groq',         status: 'connected',    color: '#10B981' },
    { name: 'Google Gemini',status: 'connected',    color: '#10B981' },
    { name: 'Cerebras',     status: 'disconnected', color: '#6B7280' },
    { name: 'Cloudflare AI',status: 'disconnected', color: '#6B7280' },
    { name: 'HuggingFace',  status: 'disconnected', color: '#6B7280' },
    { name: 'Bytez',        status: 'disconnected', color: '#6B7280' },
    { name: 'NVIDIA NIM',   status: 'disconnected', color: '#6B7280' },
  ]
  return (
    <div>
      <SectionHeading>AI Connectors</SectionHeading>
      <div className="space-y-2">
        {connectors.map(c => (
          <div
            key={c.name}
            className="flex items-center justify-between px-4 py-3 rounded-xl border border-border-subtle"
            style={{ background: 'var(--bg-secondary)' }}
          >
            <div className="flex items-center gap-3">
              <div className="w-2 h-2 rounded-full" style={{ background: c.color }} />
              <span className="text-sm font-medium text-foreground-primary">{c.name}</span>
            </div>
            {c.status === 'connected' ? (
              <span className="text-xs font-medium text-green-500">Connected</span>
            ) : (
              <button className="text-xs font-medium text-accent hover:text-accent-light transition-colors">
                Connect
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function UsageTab() {
  const userId = useAuthStore(s => s.user?.id)
  const { data: history = [], isLoading: loading, isError, refetch } = useQuery({
    queryKey: ['usageHistory', userId, 'all'],
    queryFn: async () => {
      const { data } = await api.get('/usage/history')
      return data.history || []
    }
  })

  return (
    <div className="space-y-6">
      <SectionHeading>Model Analytics</SectionHeading>
      <p className="text-sm text-foreground-muted mb-4 leading-relaxed">
        Saved replies by day and model. <Link to="/usage" className="text-accent underline">Explore chat usage</Link>
      </p>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-border-subtle gap-4" style={{ background: 'var(--bg-secondary)' }}>
              <div className="space-y-2">
                <Skeleton variant="text" width="200px" />
                <Skeleton variant="text" width="100px" />
              </div>
              <Skeleton variant="rectangular" width="80px" height="24px" className="rounded-full" />
            </div>
          ))}
        </div>
      ) : isError ? <button onClick={() => refetch()}>Could not load usage. Retry</button> : history.length === 0 ? (
        <div className="p-6 text-center border border-border-subtle rounded-2xl" style={{ background: 'var(--bg-secondary)' }}>
          <Activity className="w-8 h-8 mx-auto text-foreground-muted mb-3 opacity-50" />
          <p className="text-sm text-foreground-muted">No usage data found.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((row, i) => (
            <div
              key={i}
              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-border-subtle gap-4"
              style={{ background: 'var(--bg-secondary)' }}
            >
              <div>
                <p className="text-sm font-bold text-foreground-primary truncate max-w-[200px] sm:max-w-[300px]">
                  {row.model}
                </p>
                <p className="text-xs text-foreground-muted mt-1">
                  {row.date}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-orange-400 uppercase tracking-widest px-2.5 py-1 rounded-full bg-orange-500/10 border border-orange-500/20">
                  {row.requests} replies
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DeveloperTab() {
  const userId = useAuthStore(s => s.user?.id)
  const queryClient = useQueryClient()
  const [keyName, setKeyName] = useState('')
  const [newKey, setNewKey] = useState(null)
  const [error, setError] = useState(null)
  const [copySuccess, setCopySuccess] = useState(false)

  const { data: keys = [], isLoading: loading, isError: keysFailed, refetch: reloadKeys } = useQuery({
    queryKey: ['apiKeys', userId],
    queryFn: async () => {
      const { data } = await api.get('/api-keys')
      if (!Array.isArray(data)) throw new Error('Invalid key list')
      return data
    }
  })

  const createMutation = useMutation({
    mutationFn: async (name) => {
      const { data } = await api.post('/api-keys', { name })
      return data
    },
    onSuccess: (data) => {
      setNewKey(data.key)
      setKeyName('')
      queryClient.invalidateQueries({ queryKey: ['apiKeys', userId] })
    },
    onError: (err) => setError(err.response?.data?.error || 'Failed to create API key.')
  })

  const revokeMutation = useMutation({
    mutationFn: async (id) => await api.delete(`/api-keys/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['apiKeys', userId] }),
    onError: () => setError('Failed to revoke API key.')
  })

  const handleCreate = (e) => {
    e.preventDefault()
    if (!keyName.trim()) return
    setError(null)
    createMutation.mutate(keyName.trim())
  }

  const handleRevoke = (id) => {
    if (!confirm('Are you sure you want to revoke this API key? This cannot be undone.')) return
    setError(null)
    revokeMutation.mutate(id)
  }

  const handleCopy = () => {
    if (!newKey) return
    navigator.clipboard.writeText(newKey)
    setCopySuccess(true)
    setTimeout(() => setCopySuccess(false), 2000)
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-foreground-muted mb-4 leading-relaxed">
          API keys allow you to integrate Codeva completions programmatically into your scripts, CLI tools, and development workflows. Keep your keys secret.
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-xl text-sm border" style={{ background: 'rgba(220,38,38,0.08)', borderColor: 'rgba(220,38,38,0.2)', color: '#FCA5A5' }}>
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* New Key Display Box */}
      <AnimatePresence>
        {newKey && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="rounded-2xl border p-5 relative overflow-hidden mb-4"
            style={{ borderColor: 'rgba(217,119,87,0.25)', background: 'rgba(217,119,87,0.05)' }}
          >
            <div className="relative z-10">
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5" style={{ color: '#D97757' }}>
                <Zap className="w-4 h-4" />
                API Key Generated Successfully
              </h4>
              <p className="text-xs text-foreground-muted mb-3">
                Make sure to copy your API key now. You won't be able to see it again!
              </p>
              <div className="flex items-center gap-2 bg-background-tertiary border border-border-subtle rounded-xl p-2.5">
                <code className="text-xs font-mono text-foreground-primary flex-1 break-all select-all">
                  {newKey}
                </code>
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-colors shrink-0"
                  style={{ background: '#D97757' }}
                >
                  {copySuccess ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copySuccess ? 'Copied' : 'Copy'}
                </button>
              </div>
              <button
                onClick={() => setNewKey(null)}
                className="mt-3 text-xs text-foreground-muted hover:text-foreground-secondary underline"
              >
                Close
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create Key Form */}
      <form onSubmit={handleCreate} className="flex gap-2 items-center">
        <TextInput
          value={keyName}
          onChange={setKeyName}
          placeholder="Key name (e.g. VS Code Extension)"
          className="flex-1"
        />
        <button
          type="submit"
          disabled={!keyName.trim()}
          className="px-4 py-2.5 rounded-xl text-sm font-semibold text-white transition-colors shrink-0 disabled:opacity-50"
          style={{ background: '#D97757' }}
        >
          Create key
        </button>
      </form>

      {/* Keys List */}
      <div className="space-y-3 mt-6">
        <SectionHeading>Active Keys</SectionHeading>
        {loading ? (
          <div className="space-y-2">
            {[1, 2].map(i => (
              <div key={i} className="flex items-center justify-between p-4 rounded-xl border border-border-subtle" style={{ background: 'var(--bg-secondary)' }}>
                <div className="space-y-2">
                  <Skeleton variant="text" width="150px" />
                  <Skeleton variant="text" width="250px" />
                  <Skeleton variant="text" width="180px" className="h-2" />
                </div>
                <Skeleton variant="rectangular" width="60px" height="30px" className="rounded-lg" />
              </div>
            ))}
          </div>
        ) : keysFailed ? <button onClick={() => reloadKeys()}>Could not load keys. Retry</button> : keys.length === 0 ? (
          <p className="text-sm text-foreground-muted italic">No active API keys found.</p>
        ) : (
          <div className="space-y-2">
            {keys.map(k => (
              <div
                key={k._id}
                className="flex items-center justify-between p-4 rounded-xl border border-border-subtle"
                style={{ background: 'var(--bg-secondary)' }}
              >
                <div>
                  <p className="text-sm font-medium text-foreground-primary">{k.name}</p>
                  <code className="text-xs font-mono text-foreground-muted">{k.key}</code>
                  <p className="text-[10px] text-foreground-muted mt-1">
                    Created {new Date(k.created_at).toLocaleDateString()}
                    {k.last_used_at && ` · Last used ${new Date(k.last_used_at).toLocaleDateString()}`}
                  </p>
                </div>
                <button
                  onClick={() => handleRevoke(k._id)}
                  className="text-xs font-medium text-red-500 hover:text-red-400 transition-colors px-3 py-1.5 rounded-lg border border-red-500/20 bg-red-500/5 hover:bg-red-500/10"
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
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
  const [activeTab, setActiveTab] = useState('general')
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState(null)
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [userPlan, setUserPlan] = useState('free')

  useEffect(() => {
    // Fetch stats and plan
    const fetchPlan = () => {
      api.get('/auth/me/stats')
        .then(res => {
           if (res.data?.plan) setUserPlan(String(res.data.plan).toLowerCase())
        })
        .catch(err => console.error('Error fetching plan/stats', err))
    }
    
    fetchPlan()

    const searchParams = new URLSearchParams(location.search)
    if (searchParams.get('success') === 'true') {
      let attempts = 0
      const interval = setInterval(() => {
        attempts++
        api.get('/auth/me/stats').then(res => {
          if (res.data?.plan && String(res.data.plan).toLowerCase() !== 'free') {
            setUserPlan(String(res.data.plan).toLowerCase())
            clearInterval(interval)
            navigate(location.pathname, { replace: true })
          } else if (attempts >= 10) {
            clearInterval(interval)
          }
        }).catch(() => {})
      }, 2000)
      return () => clearInterval(interval)
    }
  }, [location.search, navigate, location.pathname])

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
    if (tabId === 'general') navigate('/settings')
    else if (tabId === 'privacy') navigate('/settings/security')
    else if (tabId === 'capabilities') navigate('/settings/personas')
    else navigate(`/settings/${tabId}`)
  }

  useEffect(() => {
    fetchSettings()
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
      mapped.theme = v === 'light' ? 'Light' : v === 'system' ? 'System' : 'Dark'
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

  const fetchSettings = async () => {
    try {
      const { data } = await api.get('/settings')
      const frontendForm = toFrontendSettings(data)
      if (!frontendForm.full_name) delete frontendForm.full_name
      setSettings(prev => ({ ...prev, ...frontendForm }))
      if (data.display_name) {
        localStorage.setItem('user_name', data.display_name)
      }
    } catch (err) {
      // Use defaults — backend may not be live yet
      const stored = {}
      Object.keys(DEFAULT_SETTINGS).forEach(k => {
        const v = localStorage.getItem(`setting_${k}`)
        if (v !== null) {
          stored[k] = v === 'true' ? true : v === 'false' ? false : v
        }
      })
      setSettings(prev => ({ ...prev, ...stored }))
    }
  }

  const { user } = useAuthStore()

  useEffect(() => {
    if (user?.email) {
      setSettings(prev => ({ ...prev, email: user.email, full_name: prev.full_name || user.user_metadata?.name || '' }))
    }
  }, [user])

  useEffect(() => {
    if (!settings.theme) return
    const themeVal = (settings.theme || 'dark').toLowerCase()
    import('@lib/theme.js').then(({ applyAppearanceTheme }) => {
      applyAppearanceTheme(themeVal)
    })
    localStorage.setItem('setting_theme', themeVal)
    // Sync to global settings store for cross-component reactivity
    useSettingsStore.getState().setTheme(themeVal, false)
  }, [settings.theme])

  useEffect(() => {
    if (!settings.chat_font) return
    const root = document.documentElement
    const fontVal = settings.chat_font.toLowerCase()
    root.classList.remove('font-sans', 'font-serif', 'font-mono')
    if (fontVal === 'serif' || fontVal === 'instrument serif') {
      root.classList.add('font-serif')
    } else if (fontVal === 'mono' || fontVal === 'jetbrains mono') {
      root.classList.add('font-mono')
    } else {
      root.classList.add('font-sans')
    }
    // Sync to global store
    useSettingsStore.getState().setChatFont(settings.chat_font, false)
  }, [settings.chat_font])

  const pendingWrites = useRef(Promise.resolve())
  const saveTimer = useRef()
  useEffect(() => () => clearTimeout(saveTimer.current), [])
  const handleUpdate = useCallback(async (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }))
    localStorage.setItem(`setting_${key}`, value)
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
      const LANG_NAMES = { EN: 'English (United States)', FR: 'Français (France)', DE: 'Deutsch (Deutschland)', HI: 'हिन्दी (भारत)', ES: 'Español (Latinoamérica)', IT: 'Italiano (Italia)', JA: '日本語 (日本)', KO: '한국어 (대한민국)', PT: 'Português (Brasil)', ID: 'Indonesia (Indonesia)', UR: 'اردو (Urdu)' }
      useSettingsStore.getState().setLanguage(code, LANG_NAMES[code] || code, false)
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
      await write
      if (pendingWrites.current !== settled) return
      setSaved(true)
      saveTimer.current = setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      if (pendingWrites.current !== settled) return
      setError("This change is saved locally. Account sync failed. Please try again.")
    } finally {
      if (pendingWrites.current === settled) setSaving(false)
    }
  }, [])

  const handleDownloadData = async () => {
    try {
      const { data: threadData } = await api.get('/chat')
      const payload = {
        settings,
        threads: threadData || [],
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

  const handleUpgradeToPro = async (plan = 'pro') => {
    try {
      setSaving(true)
      const { data } = await api.post('/stripe/checkout', { plan })
      if (data?.url) {
        window.location.href = data.url
      } else {
        alert('Could not start checkout. Please try again.')
      }
    } catch (e) {
      const msg = e?.response?.data?.error || 'Checkout is currently unavailable. Please try again later.'
      alert(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleManageBilling = async () => {
    try {
      const { data } = await api.post('/stripe/portal', {})
      if (data?.url) window.location.href = data.url
    } catch (e) {
      alert(e?.response?.data?.error || 'Could not open billing portal.')
    }
  }

  const tabContent = {
    general:      <GeneralTab      settings={settings} onUpdate={handleUpdate} />,
    account:      <AccountTab      settings={settings} onUpdate={handleUpdate} onChangePassword={handleChangePassword} onDeleteAccount={handleDeleteAccount} />,
    privacy:      <PrivacyTab      settings={settings} onUpdate={handleUpdate} onDownloadData={handleDownloadData} />,
    billing:      <BillingTab      userPlan={userPlan} onUpgrade={handleUpgradeToPro} onManageBilling={handleManageBilling} />,
    capabilities: <CapabilitiesTab settings={settings} onUpdate={handleUpdate} />,
    connectors:   <ConnectorsTab />,
    'api-keys':   <DeveloperTab />,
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
        className="w-full max-w-5xl rounded-2xl border border-border-subtle overflow-hidden"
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
            <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
              {TABS.map(tab => (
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
          <div className="cv-settings-panel flex-1 min-w-0">
            <div className="p-8">
              {/* Tab heading */}
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-semibold text-foreground-primary">
                  {TABS.find(t => t.id === activeTab)?.label}
                </h2>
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
                    <button onClick={() => setError(null)} className="ml-auto">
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
                  {tabContent[activeTab]}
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
