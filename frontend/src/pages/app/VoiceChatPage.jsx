import { speechLocale } from '../../lib/languages.js'
import { useState, useEffect, useRef, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Settings, Mic, MicOff, PhoneOff, Check, Download, AudioLines } from 'lucide-react'
import { useTTS } from '../../hooks/useTTS.js'
import { API_BASE, getFreshToken } from '../../lib/api.js'
import { openLiveVoice, supportsLive } from '../../lib/liveVoice.js'
import { checkWhisper, recordingFormat, recordTurn, recordWhisperTurn, transcribeTurn } from '../../lib/voiceInput.js'
import { motion, useReducedMotion } from 'framer-motion'
import './voiceRoom.css'

import { VOICE_MODELS, savedVoiceIndex } from './voiceChoices'
// Maximum conversation context to keep (last N exchanges to avoid token overflow)
const MAX_CONTEXT_EXCHANGES = 8  // = 16 messages (8 user + 8 assistant)

// Session time limit: 40 minutes
const SESSION_DURATION_MS = 40 * 60 * 1000

const BAR_COUNT = 32

function WaveformBars({ isActive, color = '#D97757', intensity = 1 }) {
  const barsRef = useRef([])
  if (barsRef.current.length !== BAR_COUNT) {
    barsRef.current = Array.from({ length: BAR_COUNT }, (_, i) => ({
      baseH: 6 + Math.sin(i * 0.5) * 4,
      delay: (i / BAR_COUNT) * 0.8,
      range: Math.random() * 32 * intensity + 10,
      dur: 0.4 + Math.random() * 0.5,
    }))
  }
  return (
    <div className="flex items-center justify-center gap-[4px] h-12 w-full px-4">
      {barsRef.current.map((bar, i) => (
        <motion.div
          key={i}
          className="rounded-full flex-shrink-0"
          style={{ width: 3, backgroundColor: color }}
          animate={isActive ? {
            height: [bar.baseH, bar.baseH + bar.range, bar.baseH + bar.range * 0.3, bar.baseH],
            opacity: [0.5, 1, 0.8, 0.5],
          } : { height: bar.baseH, opacity: 0.2 }}
          transition={isActive ? {
            duration: bar.dur, repeat: Infinity, delay: bar.delay, ease: 'easeInOut',
          } : { duration: 0.4 }}
        />
      ))}
    </div>
  )
}

function VoiceSphere({ isActive, orbColors }) {
  return (
    <div className="relative flex items-center justify-center" style={{ width: 200, height: 200 }}>
      {isActive && [1, 2, 3].map(ring => (
        <motion.div
          key={ring}
          className="absolute rounded-full pointer-events-none"
          style={{ border: `1px solid ${orbColors[0]}20` }}
          animate={{ width: [200, 200 + ring * 35], height: [200, 200 + ring * 35], opacity: [0.4, 0] }}
          transition={{ duration: 2, repeat: Infinity, delay: ring * 0.5, ease: 'easeOut' }}
        />
      ))}
      <motion.div
        className="rounded-full flex items-center justify-center overflow-hidden relative shadow-2xl"
        style={{ width: 200, height: 200, boxShadow: isActive ? `0 0 40px ${orbColors[0]}40` : 'none' }}
        animate={isActive ? { scale: [1, 1.03, 0.97, 1.02, 1] } : { scale: 1 }}
        transition={isActive ? { duration: 3, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.5 }}
      >
        <div className="absolute inset-0 rounded-full" style={{
          background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${orbColors[2] || '#b3e5fc'} 30%, ${orbColors[1]} 75%, ${orbColors[0]} 100%)`,
        }} />
        <motion.div
          className="absolute rounded-full opacity-60 mix-blend-overlay filter blur-xl"
          style={{ width: '140%', height: '140%', background: 'radial-gradient(circle, rgba(255,255,255,0.8) 0%, transparent 60%)' }}
          animate={isActive ? { x: [-30, 20, -10, 15, -30], y: [-25, 10, -20, 5, -25] } : { x: -10, y: -10 }}
          transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="absolute inset-0 rounded-full mix-blend-color opacity-30" style={{ backgroundColor: orbColors[0] }} />
        <div className="absolute rounded-full pointer-events-none" style={{
          width: '70%', height: '40%', top: '8%', left: '15%',
          background: 'radial-gradient(ellipse at 50% 30%, rgba(255,255,255,0.4) 0%, transparent 75%)',
          filter: 'blur(3px)',
        }} />
      </motion.div>
    </div>
  )
}

export default function VoiceChatPage() {
  const [step, setStep] = useState('select')
  const [voiceIndex, setVoiceIndex] = useState(savedVoiceIndex)
  const startAttempt = useRef(0)
  const expiryTimer = useRef()
  const [starting,setStarting] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [countdown, setCountdown] = useState(null)
  const [error, setError] = useState(null)
  // 40-minute session timer
  const [sessionTimeLeft, setSessionTimeLeft] = useState(null)  // seconds remaining
  const sessionTimerRef = useRef(null)
  const sessionStartRef = useRef(null)

  const { speak, stop, isPlaying, isLoading: ttsLoading, fallback, currentProvider, updateVoice, updateProvider, unlock, output } = useTTS()
  const live = useRef(null)
  const liveController = useRef(null)
  const [liveMode,setLiveMode]=useState('connecting')
  const canLive=supportsLive()
  const browserInput = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  const canRecord = Boolean(recordingFormat())
  const [input, setInput] = useState(() => {
    const saved = localStorage.getItem('voice_input')
    if (saved==='text') return 'text'
    if (canLive && (!saved || saved==='live')) return 'live'
    if (!canRecord || (browserInput && saved === 'browser')) return 'browser'
    return saved === 'groq' ? 'groq' : 'gemini'
  })
  const [draft,setDraft] = useState('')
  const [latency,setLatency] = useState(null)
  const began = useRef(null)
  useEffect(() => {
    if (!localStorage.getItem('tts_provider')) updateProvider('murf')
  },[updateProvider])
  useEffect(() => {
    if (isPlaying && !ttsLoading && began.current !== null) {
      setLatency(Math.round(performance.now()-began.current))
      began.current=null
    }
  },[isPlaying,ttsLoading])
  const recordedInput = input === 'groq' || input === 'gemini'
  const checking = useRef(null)
  const [capture, setCapture] = useState('idle')
  const recording = useRef(null)
  const finishRecording = useRef(null)

  const selectedVoice = VOICE_MODELS[voiceIndex] || VOICE_MODELS[0]
  const reduced = useReducedMotion()
  const [muted,setMuted]=useState(false)
  const mutedRef=useRef(false)
  const [turns,setTurns]=useState([])
  const scroll=useRef(null)
  useEffect(()=>{
    if(scroll.current) scroll.current.scrollTop=scroll.current.scrollHeight
  },[turns,transcript])

  // ── Stable refs — never change, closures always see fresh values ──────────
  const recognitionRef = useRef(null)
  const isListeningRef = useRef(false)
  const isPlayingRef = useRef(false)
  const isProcessingRef = useRef(false)
  const stepRef = useRef('select')
  const voiceIndexRef = useRef(0)
  const finalTranscriptRef = useRef('')
  const silenceTimerRef = useRef(null)
  const countdownRef = useRef(null)
  const abortControllerRef = useRef(null)
  const messagesRef = useRef([]) // conversation history (no setState needed for AI calls)

  // Keep refs in sync
  useEffect(() => { isPlayingRef.current = isPlaying }, [isPlaying])
  useEffect(() => { isProcessingRef.current = isProcessing }, [isProcessing])
  useEffect(() => { isListeningRef.current = isListening }, [isListening])
  useEffect(() => { stepRef.current = step }, [step])
  useEffect(() => { voiceIndexRef.current = voiceIndex }, [voiceIndex])

  // ── Sync voice choice to TTS hook when session becomes active ────────────
  useEffect(() => {
    if (step === 'active' && currentProvider !== 'browser') {
      updateVoice(selectedVoice.id)
    }
  }, [step, selectedVoice.id, currentProvider, updateVoice])
  useEffect(()=>{live.current?.speaking(isPlaying)},[isPlaying])

  // ── Core: send text to AI and stream back sentence-by-sentence ───────────
  const sendToAI = useCallback(async (text) => {
    if (!text.trim() || isProcessingRef.current || stepRef.current!=='active') return
    if (mutedRef.current) return
    began.current=performance.now()
    setLatency(null)
    const userText = text.trim()
    setIsProcessing(true)
    isProcessingRef.current = true
    setError(null)

    // Live mode keeps the echo-cancelled microphone open during replies.
    const previousRecognition = recognitionRef.current
    recognitionRef.current=null
    try { previousRecognition?.stop() } catch {}
    if (!liveController.current) {
      isListeningRef.current=false
      setIsListening(false)
    }

    const voiceId = VOICE_MODELS[voiceIndexRef.current]?.id || 'gemini_female'

    // Add user turn to history
    messagesRef.current = [...messagesRef.current, { role: 'user', content: userText }]

    // Trim context to last MAX_CONTEXT_EXCHANGES exchanges to avoid token overflow
    if (messagesRef.current.length > MAX_CONTEXT_EXCHANGES * 2) {
      messagesRef.current = messagesRef.current.slice(-MAX_CONTEXT_EXCHANGES * 2)
    }

    setTurns(messagesRef.current)
    const controller = new AbortController()
    abortControllerRef.current = controller

    let fullReply = ''
    let spokenUpTo = 0

    // Sentence-boundary splitter — speaks each sentence as soon as it arrives
    const speakNextSentence = (text, flush = false) => {
      const segment = text.slice(spokenUpTo)
      // Begin playback on the first substantial clause while later tokens arrive.
      const re = spokenUpTo === 0
        ? /[.!?।]+(?:\s|$)|(?<=.{24})[,;:]\s/g
        : /[.!?।]+(?:\s|$)/g
      let match
      let lastEnd = 0
      while ((match = re.exec(segment)) !== null) {
        const sentence = segment.slice(lastEnd, match.index + match[0].length).trim()
        // Remove any residual markdown before speaking
        const clean = sentence.replace(/[*_`#\[\]]/g, '').trim()
        if (clean) speak(clean)
        lastEnd = match.index + match[0].length
      }
      if (flush) {
        const tail = segment.slice(lastEnd).replace(/[*_`#\[\]]/g, '').trim()
        if (tail) speak(tail)
        lastEnd = segment.length
      }
      spokenUpTo += lastEnd
    }

    try {
      const token = await getFreshToken()
      if (controller.signal.aborted) return
      if (!token) throw new Error('Session expired')
      const res = await fetch(`${API_BASE}/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          voiceId,
          language: localStorage.getItem('user_language'),
          messages: messagesRef.current.map(m => ({ role: m.role, content: m.content })),
          model: 'auto',
          purpose: 'voice',
          stream: true,
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        throw new Error('Voice request failed')
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''

      readEvents: while (true) {
        const { done, value } = await reader.read()
        if (controller.signal.aborted) return
        buf += decoder.decode(value, { stream: !done })
        const lines = buf.split('\n')
        buf = done ? '' : lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          const raw = line.slice(5).trim()
          if (!raw) continue
          if (raw === '[DONE]') {
            void reader.cancel().catch(() => {})
            break readEvents
          }
          const parsed = JSON.parse(raw)
          if (parsed.type === 'error') throw new Error('Voice service unavailable')
          if (parsed.type === 'token' && parsed.content) {
            fullReply += parsed.content
            speakNextSentence(fullReply)
          }
        }
        if (done) break
      }

      if (!fullReply.trim()) throw new Error('Empty response')
      // Flush remaining text
      speakNextSentence(fullReply, true)

      // Save assistant turn to history
      messagesRef.current = [...messagesRef.current, { role: 'assistant', content: fullReply }]
      setTurns(messagesRef.current)
    } catch (err) {
      if (controller.signal.aborted || err.name === 'AbortError') return
      controller.abort()
      setError('Connection error — please try again.')
      speak('I had a small hiccup. Please try again.')
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
        setIsProcessing(false)
        isProcessingRef.current = false
      }
    }
  }, [speak]) // speak is stable from useTTS

  async function record(clip) {
    if (recording.current || stepRef.current !== 'active') return
    const controller = new AbortController()
    recording.current = controller
    setCapture(clip?'sending':'requesting')
    setError(null)
    try {
      const captureOptions = {
        signal: controller.signal,
        onStart: finish => {
          finishRecording.current = finish
          setCapture('recording')
          setIsListening(true)
        },
        onSending: () => {
          setCapture('sending')
          setIsListening(false)
        },
      }
      const text = input === 'groq'
        ? await recordWhisperTurn({ ...captureOptions, onPartial: setTranscript })
        : await transcribeTurn(clip || await recordTurn(captureOptions), controller.signal)
      if (!controller.signal.aborted) sendToAI(text)
    } catch (err) {
      if (controller.signal.aborted) return
      setError(err.name === 'NotAllowedError' ? 'Microphone permission denied. Allow access to record.'
        : err.name === 'Error' ? err.message : 'Could not transcribe this turn. Check your connection and microphone.')
    } finally {
      if (recording.current === controller) {
        recording.current = null
        finishRecording.current = null
        setTranscript('')
        setCapture('idle')
        setIsListening(false)
      }
    }
  }

  function chooseInput(provider) {
    if (liveController.current && provider!=='live') {
      liveController.current.abort()
      liveController.current=null
      live.current=null
      mutedRef.current=false
      setMuted(false)
      setCapture('idle')
      setIsListening(false)
      isListeningRef.current=false
      setTranscript('')
    }
    setInput(provider)
    localStorage.setItem('voice_input', provider)
    setError(null)
  }

  function cancelRecording() {
    recording.current?.abort()
    recording.current = null
    finishRecording.current = null
    setTranscript('')
    setCapture('idle')
    setIsListening(false)
  }

  // ── Recognition lifecycle — created ONCE per session ─────────────────────
  const startRecognition = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) {
      setError('Speech recognition not supported. Use Chrome or Edge.')
      return
    }

    // If already running, don't create a new one
    if (recognitionRef.current) return

    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1

    // Language detection
    const savedLang = localStorage.getItem('user_language') || 'EN'
    rec.lang = speechLocale(savedLang)

    const current = () => recognitionRef.current === rec && stepRef.current === 'active'
    rec.onstart = () => {
      if (!current()) { rec.stop(); return }
      setIsListening(true)
      isListeningRef.current = true
    }

    rec.onresult = (event) => {
      if (!current()) return
      // If AI is speaking or thinking, interrupt it INSTANTLY
      if (isPlayingRef.current || isProcessingRef.current) {
        abortControllerRef.current?.abort()
        stop()
        clearTimeout(silenceTimerRef.current)
        clearInterval(countdownRef.current)
        setCountdown(null)
      }

      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript
        if (event.results[i].isFinal) {
          finalTranscriptRef.current += t
          // Browser has already reported a final result. Coalesce adjacent finals.
          clearTimeout(silenceTimerRef.current)
          clearInterval(countdownRef.current)
          let remaining = 0.15
          setCountdown(remaining)
          countdownRef.current = setInterval(() => {
            remaining -= 0.1
            setCountdown(Math.max(0, remaining))
          }, 100)
          silenceTimerRef.current = setTimeout(() => {
            clearInterval(countdownRef.current)
            setCountdown(null)
            const toSend = finalTranscriptRef.current.trim()
            if (toSend) {
              finalTranscriptRef.current = ''
              setTranscript('')
              sendToAI(toSend)
            }
          }, 150)
        } else {
          interim += t
          // Cancel countdown while still speaking
          clearTimeout(silenceTimerRef.current)
          clearInterval(countdownRef.current)
          setCountdown(null)
        }
      }
      setTranscript((finalTranscriptRef.current + interim).trim())
    }

    rec.onerror = event => {
      if (!current() || event.error==='no-speech') return
      recognitionRef.current=null
      stepRef.current='select'
      clearInterval(sessionTimerRef.current)
      clearInterval(countdownRef.current)
      clearTimeout(silenceTimerRef.current)
      clearTimeout(expiryTimer.current)
      abortControllerRef.current?.abort()
      stop()
      setStep('select')
      setCountdown(null)
      setIsListening(false)
      isListeningRef.current=false
      setIsProcessing(false)
      isProcessingRef.current=false
      setError(event.error==='not-allowed'?'Microphone access denied. Check your browser permissions.':'Voice input stopped. Check the microphone and try again.')
    }
    rec.onend = () => {
      if (!current()) return
      recognitionRef.current=null
      isListeningRef.current=false
      setIsListening(false)
      // The session effect below restarts recognition only in browser mode.
    }

    recognitionRef.current = rec
    try {
      rec.start()
    } catch (err) {
      rec.onerror({error:'start'})
    }
  }, [sendToAI, stop])

  // Safe wrapper that doesn't create a new instance if already running
  const startRecognitionSafe = useCallback(() => {
    if (mutedRef.current || stepRef.current!=='active' || isListeningRef.current) return
    if (isProcessingRef.current || isPlayingRef.current || ttsLoading) return
    startRecognition()
  }, [startRecognition, ttsLoading])

  // Restart mic after AI finishes speaking
  useEffect(() => {
    if (input==='browser' && step === 'active' && !isPlaying && !ttsLoading && !isProcessing && !isListening && !muted) {
      const t = setTimeout(() => startRecognitionSafe(), 100)
      return () => clearTimeout(t)
    }
  }, [input, muted, isPlaying, ttsLoading, isProcessing, isListening, step, startRecognitionSafe])

  // ── Cleanup on unmount ───────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      stepRef.current = "select"
      liveController.current?.abort()
      checking.current?.abort()
      recording.current?.abort()
      recording.current = null
      startAttempt.current++
      clearTimeout(expiryTimer.current)
      try { recognitionRef.current?.stop() } catch {}
      recognitionRef.current=null
      clearTimeout(silenceTimerRef.current)
      clearInterval(countdownRef.current)
      clearInterval(sessionTimerRef.current)
      abortControllerRef.current?.abort()
      stop()
    }
  }, [])

  // ── Handlers ─────────────────────────────────────────────────────────────
  function interruptReply() {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    stop()
    isProcessingRef.current = false
    setIsProcessing(false)
  }

  function toggleMicrophone(){
    mutedRef.current=!mutedRef.current
    setMuted(mutedRef.current)
    if (live.current) {
      live.current.mute(mutedRef.current)
      setIsListening(!mutedRef.current)
      setTranscript('')
      return
    }
    if(!mutedRef.current){startRecognitionSafe();return}
    const mic=recognitionRef.current
    recognitionRef.current=null
    try{mic?.stop()}catch{}
    clearTimeout(silenceTimerRef.current)
    clearInterval(countdownRef.current)
    finalTranscriptRef.current=''
    setCountdown(null)
    setTranscript('')
    isListeningRef.current=false
    setIsListening(false)
  }

  function saveTranscript(){
    const content=turns.map(turn=>(turn.role==='user'?'You':selectedVoice.label)+': '+turn.content).join('\n\n')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}))
    link.download='Codeva-conversation.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }

  const handleStartSession = async () => {
    if (starting) return
    setError(null)
    unlock()
    if (input==='browser' && !browserInput) {
      setError('Speech recognition is unavailable in this browser.')
      return
    }
    const attempt=++startAttempt.current
    setStarting(true)
    try {
      if (input==='live') {
        const controller=new AbortController()
        liveController.current=controller
        setLiveMode('connecting')
        const connection=await openLiveVoice({
          signal:controller.signal,
          onMode:mode=>{setLiveMode(mode);setIsListening(!mutedRef.current)},
          onDraft:setTranscript,
          onInterrupt:interruptReply,
          onSending:value=>setCapture(value?'sending':'idle'),
          onTurn:text=>{
            if (controller.signal.aborted || mutedRef.current) return
            interruptReply()
            void sendToAI(text)
          },
          onError:(msg,fatal)=>{if (fatal) handleEndSession(); setError(msg)},
        })
        if (attempt!==startAttempt.current) {controller.abort();return}
        live.current=connection
      } else if (input === 'groq') {
        checking.current = new AbortController()
        await checkWhisper(checking.current.signal)
      } else if (input==='browser') {
        const stream=await navigator.mediaDevices.getUserMedia({ audio:true })
        stream.getTracks().forEach(track=>track.stop())
      }
      if (attempt!==startAttempt.current) return
    } catch (err) {
      if (attempt!==startAttempt.current) return
      liveController.current?.abort()
      liveController.current=null
      setError(input==='live' && err.name!=='NotAllowedError' ? 'Could not start live input. Check your connection or choose another input.'
        : input === 'groq' ? (err.name === 'Error' ? err.message : 'Could not check Groq Whisper. Try again or choose another input.')
        : 'Microphone access denied. Please allow mic access and try again.')
      return
    } finally {
      checking.current = null
      if (attempt===startAttempt.current) setStarting(false)
    }
    mutedRef.current=false
    setMuted(false)
    setTurns([])
    messagesRef.current = []
    setTranscript('')
    finalTranscriptRef.current = ''
    stepRef.current='active'
    setStep('active')
    if (recordedInput) record()

    // Start 40-minute session countdown
    sessionStartRef.current = Date.now()
    const totalSeconds = Math.floor(SESSION_DURATION_MS / 1000)
    setSessionTimeLeft(totalSeconds)
    sessionTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - sessionStartRef.current
      const remaining = Math.max(0, Math.floor((SESSION_DURATION_MS - elapsed) / 1000))
      setSessionTimeLeft(remaining)
      if (remaining <= 0) {
        // Session expired — end gracefully
        clearInterval(sessionTimerRef.current)
        speak("Our session time is up. Please come back tomorrow for more conversation.")
        expiryTimer.current=setTimeout(() => handleEndSession(), 4000)
      } else if (remaining === 120) {
        speak("Just a reminder — we have two minutes left in our session.")
      }
    }, 1000)

    // Browser recognition resumes automatically after each spoken reply.
  }

  const handleEndSession = useCallback(() => {
    liveController.current?.abort()
    liveController.current=null
    live.current=null
    setStarting(false)
    stepRef.current = "select"
    checking.current?.abort()
    cancelRecording()
    startAttempt.current++
    clearTimeout(expiryTimer.current)
    abortControllerRef.current?.abort()
    stop()
    try { recognitionRef.current?.stop() } catch {}
    recognitionRef.current=null
    clearTimeout(silenceTimerRef.current)
    clearInterval(countdownRef.current)
    clearInterval(sessionTimerRef.current)
    setStep('select')
    setIsListening(false)
    isListeningRef.current = false
    setIsProcessing(false)
    isProcessingRef.current = false
    setTranscript('')
    setCountdown(null)
    began.current=null
    setLatency(null)
    setDraft('')
    setSessionTimeLeft(null)
  }, [stop])

  // ── Status label ─────────────────────────────────────────────────────────
  const statusLabel = input==='live' && liveMode==='connecting' ? 'Connecting microphone…'
    : capture === 'sending' ? 'Transcribing…'
    : capture === 'requesting' ? 'Waiting for microphone…'
    : isPlaying && !ttsLoading
    ? 'Speaking…'
    : isProcessing || ttsLoading
    ? 'Thinking…'
    : countdown !== null
    ? `Sending in ${countdown.toFixed(1)}s…`
    : isListening
    ? 'Listening…'
    : 'Ready…'

  const active=step==='active'
  const remaining=Math.max(0,sessionTimeLeft??0)
  const clock=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')
  const animate=active && !reduced && (isListening || isPlaying || isProcessing)
  return <main className="cv-room" style={{'--tint':selectedVoice.color}}>
    <header>
      <Link to="/chat" onClick={handleEndSession} aria-label="Return to chat"><ArrowLeft size={18}/> Chat</Link>
      <h1><AudioLines size={18}/> Voice chat</h1>
      <Link to="/voice-settings" onClick={handleEndSession} aria-label="Voice settings"><Settings size={18}/><span>Voice settings</span></Link>
    </header>
    <div className="cv-room-grid">
      <section className="cv-room-stage">
        <small>{active?clock+' remaining':'Microphone off'}</small>
        <div className="cv-room-orbit" aria-hidden><VoiceSphere isActive={animate} orbColors={selectedVoice.orbColors}/></div>
        <h2>{selectedVoice.label}</h2>
        <p role="status">{active?muted&&!isPlaying&&!isProcessing?'Microphone muted':statusLabel:selectedVoice.desc}</p>
        <div aria-hidden><WaveformBars isActive={animate} color={selectedVoice.orbColors[2]}/></div>
        {active && input==='text' && <form className="cv-room-note" onSubmit={event=>{
          event.preventDefault()
          if (!draft.trim() || isProcessing || capture!=='idle') return
          interruptReply()
          unlock()
          void sendToAI(draft)
          setDraft('')
        }}>
          <input aria-label="Type a message" placeholder="Type a message" maxLength={1600} value={draft} onChange={event=>setDraft(event.target.value)}/>
          <button disabled={isProcessing || capture!=='idle' || !draft.trim()}>Send</button>
          <label>Send a WAV voice note · up to 1 MB
            <input type="file" accept=".wav,audio/wav" disabled={isProcessing || capture!=='idle'} onChange={event=>{
              const file=event.target.files?.[0]
              event.target.value=''
              if (!file) return
              if (file.size>1000000 || !file.name.toLowerCase().endsWith('.wav')) return setError('Choose a WAV file up to 1 MB.')
              interruptReply()
              unlock()
              void record(file.slice(0,file.size,'audio/wav'))
            }}/>
          </label>
        </form>}
        {active && latency!==null && <p>Text to playback · {(latency/1000).toFixed(2)} s · {fallback?'Device voice':output}</p>}
        {active?<div className="cv-room-controls">
          {(isProcessing || ttsLoading || isPlaying) && <button onClick={interruptReply}>Interrupt reply</button>}
          {input==='text' ? null : recordedInput ? <>
            <button disabled={capture !== 'recording' && (isPlaying || ttsLoading || isProcessing || capture !== 'idle')}
              onClick={() => capture === 'recording' ? finishRecording.current?.() : record()}>
              <Mic size={18}/>{capture === 'recording' ? 'Send recording' : 'Record turn'}
            </button>
            {capture !== 'idle' && <button onClick={cancelRecording}>Cancel turn</button>}
          </> : <button aria-pressed={muted} onClick={toggleMicrophone}>{muted?<MicOff size={18}/>:<Mic size={18}/>}{muted?'Unmute':'Mute'}</button>}
          <button className="cv-room-end" onClick={handleEndSession}><PhoneOff size={18}/> End session</button>
        </div>:<button className="cv-room-start" aria-label={'Start voice session with '+selectedVoice.label} disabled={starting} onClick={handleStartSession}><Mic size={18}/>{starting?'Connecting…':'Start conversation'}</button>}
        {error&&<p role="alert">{error}</p>}
        {active && (recordedInput || input==='live') && browserInput && error && capture === 'idle' &&
          <button onClick={() => chooseInput('browser')}>Switch to hands-free browser input</button>}
        {active && fallback && <p>Using browser speech where supported.</p>}
        {active && !fallback && isPlaying && !ttsLoading && <p>Audio · {output==='murf'?'Murf':output==='fish'?'Fish Audio':output==='browser'?'Browser':'Google Gemini'}</p>}
      </section>
      <aside>
        {active?<><h2>Live transcript</h2>
          <p>{input==='text' ? 'Microphone off. Type or send a voice note.' : input==='live' ? (liveMode==='fish'?'Fish Audio live · Speak anytime to interrupt.':liveMode==='gemini'?'Gemini hands-free · Fish live input unavailable. Pause to send each turn.':'Connecting to Fish Audio…')
            : input === 'groq' ? 'Groq Whisper transcribes every 10 seconds. Tap Send recording to ask, or wait up to 45 seconds.'
            : recordedInput ? 'Tap Send recording to transcribe with Gemini. Turns send automatically at 45 seconds.' : 'Hands-free browser input'}</p>
          <div className="cv-room-log" ref={scroll} role="log">
            {!turns.length&&!transcript&&<p>Speak when you’re ready. Your words will appear here.</p>}
            {turns.map((turn,i)=><div key={i}><b>{turn.role==='user'?'You':selectedVoice.label}</b><p>{turn.content}</p></div>)}
            {transcript && (isListening || capture === 'sending') && <div><b>You · live</b><p>{transcript}</p></div>}
          </div>
          <button disabled={!turns.length} onClick={saveTranscript}><Download size={16}/> Save visible turns</button>
        </>:<>
          <h2>Conversation input</h2>
          <div className="cv-room-source">
            <button disabled={starting} aria-pressed={input==='text'} onClick={()=>chooseInput('text')}>Text or WAV</button>
            <button disabled={starting || !canLive} aria-pressed={input==='live'} onClick={()=>chooseInput('live')}>Live call</button>
            <button disabled={starting || !canRecord} aria-pressed={input === 'gemini'} onClick={() => chooseInput('gemini')}>Gemini</button>
            <button disabled={starting || !canRecord} aria-pressed={input === 'groq'} onClick={() => chooseInput('groq')}>Groq Whisper</button>
            <button disabled={starting || !browserInput} aria-pressed={input === 'browser'} onClick={() => chooseInput('browser')}>Browser</button>
          </div>
          <p>{input==='text' ? 'Hear spoken replies without opening the microphone. WAV files go to Gemini for transcription when selected.' : input==='live' ? 'Streams microphone audio to Fish Audio. If unavailable, Gemini receives each spoken turn after a pause. You can interrupt replies or mute anytime.'
            : input === 'groq' ? 'Starting sends audio to Groq every 10 seconds and when you finish. Cancel stops future uploads. Each turn ends after 45 seconds.'
            : recordedInput ? 'Start to record. Audio goes to Google Gemini when you tap Send or after 45 seconds.' : 'Hands-free speech recognition. Your browser may send audio to its speech service.'}</p>
          <h2>Choose a voice</h2>
          <div className="cv-room-source">
            {['gemini','fish','murf','browser'].map((provider,i)=><button key={provider} disabled={starting} aria-pressed={currentProvider===provider} onClick={()=>updateProvider(provider)}>{['Gemini audio','Fish Audio','Murf','Device voice'][i]}</button>)}
          </div>
          <p>{currentProvider==='murf'?'Murf reads Hindi and English replies with Gemini as backup.':currentProvider==='fish'?'Fish Audio reads replies with Gemini as backup.':currentProvider === 'browser' ? 'Your browser voice reads replies in the selected style.' : 'Google Gemini reads replies, with browser speech as a backup.'}</p>
          {VOICE_MODELS.map((v,i)=><button className="cv-room-choice" key={v.id} aria-pressed={i===voiceIndex} disabled={starting} onClick={()=>{setVoiceIndex(i);localStorage.setItem('voice_page_index',String(i))}}>
            <i style={{background:'radial-gradient(circle at 30% 25%, white, '+v.color+' 55%, #1a142a)'}}/>
            <span>{v.label}<small>{v.desc}</small></span>{i===voiceIndex&&<Check size={16}/>}
          </button>)}
          <p>Sessions last up to 40 minutes. Starting a session asks your browser for microphone access.</p>
          <Link to="/voice"><AudioLines size={17}/> Preview voices in the studio</Link>
        </>}
      </aside>
    </div>
  </main>
}
