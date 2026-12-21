import { API_BASE, getFreshToken } from './api.js'
import { requestSpeech,playStream } from './streamSpeech.js'

const TTS_PROVIDERS = {
  auto: { name:'Codeva', description:'Automatic speech routing' },
  murf: { name:'Murf · Gemini backup', description:'Streaming Hindi and English speech' },
  fish: {
    name: 'Fish Audio · Gemini backup',
    description: 'Streaming speech for voice calls',
    voices: [
      {id:'gemini_female',name:'Saraswati'},
      {id:'gemini_female_2',name:'Lakshmi'},
      {id:'gemini_male_1',name:'Madhav'},
    ],
  },
  gemini: {
    name: 'Google Gemini Flash TTS',
    description: 'Google Gemini Flash Text-to-Speech (Server-side)',
    voices: [
      { id: 'gemini_female_2', name: 'Lakshmi' , gender: 'female', accent: 'multilingual' },
      { id: 'gemini_female', name: 'Saraswati', gender: 'female', accent: 'multilingual' },
      { id: 'gemini_male_1', name: 'Madhav', gender: 'male', accent: 'multilingual' },
      { id: 'gemini_male_2', name: 'Sankalp (Fast & Expressive)', gender: 'male', accent: 'multilingual' },
    ],
  },
  browser: {
    name: 'Browser Native',
    description: 'Browser speech synthesis • availability depends on your device',
    voices: [], // Will be loaded from browser
  },
}

class TTSService {
  constructor() {
    this.generation = 0
    this.currentProvider = 'gemini'
    this.currentVoice = 'gemini_female'
    this.currentSpeed = 1.15 // Fast but natural human speed
    this.currentPitch = 1.0 // Natural pitch
    this.browserVoices = []
    this.retryAt = 0
    this.fallback = false

    // Prefetching & Playback Queue
    this.queue = []
    this.isFetching = false
    this.isPlaying = false

    this.activeAudio = null
    this.activeAudioUrl = null
    this.activeFetchController = null
    this.stopped = false

    // State callback
    this.onStateChange = null

    // Load browser voices
    if ('speechSynthesis' in window) {
      this.browserVoices = window.speechSynthesis.getVoices()
      window.speechSynthesis.onvoiceschanged = () => {
        this.browserVoices = window.speechSynthesis.getVoices()
      }
    }
  }

  _notifyState() {
    if (this.onStateChange) {
      const isActuallyPlaying = this.isPlaying || (this.queue.length > 0)
      this.onStateChange({
        isPlaying: isActuallyPlaying,
        isLoading: this.buffering || (this.isFetching && !this.isPlaying),
        fallback: this.fallback && this.currentProvider !== 'browser',
        output: this.output || this.currentProvider,
      })
    }
  }

  setProvider(provider) {
    if (TTS_PROVIDERS[provider]) {
      this.currentProvider = provider
      if (provider !== 'browser') {
        this.currentVoice = 'gemini_female'
      } else if (provider === 'browser' && this.browserVoices.length > 0) {
        this.currentVoice = this.browserVoices[0].name
      }
    }
  }

  setVoice(voiceId) {
    this.currentVoice = voiceId
  }

  setSpeed(speed) {
    if (!Number.isFinite(speed)) return
    this.currentSpeed = Math.min(Math.max(speed, 0.25), 4.0)
  }

  setPitch(pitch) {
    if (!Number.isFinite(pitch)) return
    this.currentPitch = Math.min(Math.max(pitch, 0.5), 2.0)
  }

  getVoices(provider = this.currentProvider) {
    if (provider === 'auto' || provider === 'fish' || provider === 'murf') return TTS_PROVIDERS.fish.voices
    if (provider === 'gemini') {
      return TTS_PROVIDERS.gemini.voices
    } else if (provider === 'browser') {
      return this.browserVoices.map(v => ({
        id: v.name,
        name: v.name,
        gender: 'unknown',
        accent: v.lang,
      }))
    }
    return []
  }

  getProviders() {
    return Object.keys(TTS_PROVIDERS).map(key => ({
      id: key,
      ...TTS_PROVIDERS[key],
    }))
  }

  async fetchGeminiAudio(text) {
    if (this.stopped || Date.now() < this.retryAt) return null
    const controller = new AbortController()
    this.activeFetchController = controller
    try {
      const token = await getFreshToken()
      if (!token || controller.signal.aborted) return null

      const response = await fetch(`${API_BASE}/tts`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text,
          voice_id: this.currentVoice || 'gemini_female',
        }),
      })

      if ([429, 502, 503].includes(response.status)) {
        const seconds = Number(response.headers.get('Retry-After')) || 60
        this.retryAt = Date.now() + 1000 * Math.min(600, Math.max(1, seconds))
        return null
      }

      if (!response.ok) throw new Error(`Gemini TTS API status ${response.status}`)
      return await response.blob()
    } catch (error) {
      if (error?.name === 'AbortError' || this.stopped) return null
      throw error
    } finally {
      if (this.activeFetchController === controller) this.activeFetchController = null
    }
  }

  pickBrowserVoice(voices, text = '') {
    if (!voices || voices.length === 0) return null
    const wantMale = /male/.test(this.currentVoice) && !/female/.test(this.currentVoice)
    const wantFemale = /female/.test(this.currentVoice)

    const femaleHints = ['female', 'swara', 'kalpana', 'lekha', 'heera', 'aoede', 'zira', 'aria', 'jenny', 'samantha', 'victoria', 'susan', 'hazel', 'eva', 'sonia', 'michelle', 'libby', 'fiona', 'tessa', 'karen', 'moira', 'serena', 'google uk english female']
    const maleHints = ['male', 'prabhat', 'hemant', 'ravi', 'madhur', 'arjun', 'charon', 'puck', 'david', 'guy', 'mark', 'george', 'ryan', 'james', 'daniel', 'alex', 'fred', 'oliver', 'google uk english male']

    const lang = /[\u0900-\u097f]/.test(text) ? 'hi' : (localStorage.getItem('user_language') || 'en').toLowerCase()
    const prefersLang = (v) => v.lang && v.lang.toLowerCase().startsWith(lang.slice(0, 2))

    const score = (v) => {
      const n = (v.name || '').toLowerCase()
      let s = 0
      if (wantFemale && femaleHints.some(h => n.split(/[^a-z]+/).includes(h))) s += 10
      if (wantMale && maleHints.some(h => n.split(/[^a-z]+/).includes(h))) s += 10
      if (wantFemale && maleHints.some(h => n.split(/[^a-z]+/).includes(h))) s -= 8
      if (wantMale && femaleHints.some(h => n.split(/[^a-z]+/).includes(h))) s -= 8
      if (prefersLang(v)) s += 3
      if (/google|microsoft|natural|online/.test(n)) s += 1
      return s
    }

    const sorted = [...voices].sort((a, b) => score(b) - score(a))
    return sorted[0] || voices[0]
  }

  async speakWithBrowser(text) {
    if (this.stopped) return
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) {
        resolve()
        return
      }

      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      const voices = window.speechSynthesis.getVoices()
      const selectedVoice = (this.currentProvider === 'browser'
        ? voices.find(v => v.name === this.currentVoice)
        : this.pickBrowserVoice(voices, text)) || voices[0]
      
      if (selectedVoice) utterance.voice = selectedVoice
      utterance.rate = this.currentSpeed
      utterance.pitch = this.currentVoice === 'gemini_male_1' ? 0.94 : this.currentPitch

      const duration = Math.max(6000, text.length * 120)
      const safetyTimeout = setTimeout(() => resolve(), duration)

      const generation=this.generation
      utterance.onstart=()=>{if(generation===this.generation)this.onPlayback?.(performance.now(),'Device')}
      utterance.onend = () => { clearTimeout(safetyTimeout); resolve() }
      utterance.onerror = () => { clearTimeout(safetyTimeout); resolve() }

      window.speechSynthesis.speak(utterance)
    })
  }

  async playAudio(audioBlob) {
    if (this.stopped) return
    const wavBlob = new Blob([audioBlob], { type: 'audio/wav' })
    const audioUrl = URL.createObjectURL(wavBlob)
    const audio = new Audio(audioUrl)
    audio.playbackRate = this.currentSpeed
    this.activeAudio = audio
    this.activeAudioUrl = audioUrl

    return new Promise((resolve) => {
      const cleanup = () => {
        URL.revokeObjectURL(audioUrl)
        if (this.activeAudio === audio) { this.activeAudio = null; this.activeAudioUrl = null }
      }
      audio.onplaying=()=>{if(this.activeAudio===audio)this.onPlayback?.(performance.now(),'WAV')}
      audio.onended = () => { cleanup(); resolve(true) }
      audio.onerror = () => { cleanup(); resolve(false) }
      audio.play().catch(() => { cleanup(); resolve(false) })
    })
  }

  unlock() {
    if (!window.AudioContext) return
    this.ctx ??= new AudioContext()
    if (this.ctx.state==='suspended') void this.ctx.resume().catch(()=>{})
  }

  speak(text) {
    if (!text || !text.trim()) return
    this.stopped = false
    this.queue.push({ text, voice:this.currentVoice, provider:this.currentProvider, blob:null, fetching:false, error:false })
    this._notifyState()
    // Immediately start fetching this item AND kick playback
    this._prefetchNext()
    this._drainPlayback()
  }

  // Prefetch the NEXT unfetched item (runs in background, non-blocking)
  async _prefetchNext() {
    if (this.isFetching || this.currentProvider === 'browser') return
    const generation = this.generation
    const item = this.queue.slice(0,2).find(i => !i.stream && !i.blob && !i.fetching && !i.error)
    if (!item) return
    this.isFetching = true
    item.fetching = true
    this._notifyState()
    try {
      if (this.ctx?.state==='running' && TTS_PROVIDERS.fish.voices.some(v=>v.id===item.voice)) {
        item.cancel=new AbortController()
        item.stream=await requestSpeech(item.text,item.voice,item.provider,item.cancel.signal)
        if (item.stream || item.cancel.signal.aborted) return
      }
      const blob = await this.fetchGeminiAudio(item.text)
      item.error = !blob?.size
      item.blob = item.error ? null : blob
    } catch {
      item.error = true
    } finally {
      if (generation !== this.generation) return
      item.fetching = false
      this.isFetching = false
      this._notifyState()
      // Prefetch the one after this too (pipeline)
      this._prefetchNext()
      // Wake up playback in case it was waiting
      this._drainPlayback()
    }
  }

  // Playback loop — plays items as soon as blobs arrive
  async _drainPlayback() {
    if (this.isPlaying || this.stopped) return
    if (this.queue.length === 0) return

    const generation = this.generation
    const item = this.queue[0]

    if (this.currentProvider === 'browser') {
      this.isPlaying = true
      this._notifyState()
      this.queue.shift()
      await this.speakWithBrowser(item.text)
      if (generation !== this.generation) return
      this.isPlaying = false
      this._notifyState()
      if (!this.stopped) this._drainPlayback()
      return
    }

    if (item.stream) {
      this.queue.shift()
      this.playingStream=item.cancel
      this.buffering=true
      this.isPlaying=true
      this.fallback=false
      this.output=item.stream.headers.get('X-Voice-Provider') || item.provider
      this._notifyState()
      this._prefetchNext()
      let started=false
      try {
        await playStream(this.ctx,item.stream,this.currentSpeed,item.cancel.signal,delayMs=>{
          started=true
          this.onPlayback?.(performance.now()+delayMs,'Stream')
          this.buffering=false
          this._notifyState()
        })
      } catch {
        if (generation!==this.generation) return
        if (!started) {
          this.fallback=true
          this._notifyState()
          await this.speakWithBrowser(item.text)
        }
      }
      if (generation!==this.generation) return
      this.playingStream=null
      this.buffering=false
      this.isPlaying=false
      this._notifyState()
      this._drainPlayback()
    } else if (item.blob) {
      this.output='gemini'
      this.fallback = false
      this.isPlaying = true
      this._notifyState()
      this.queue.shift()
      // Start prefetching the next item immediately while this plays
      this._prefetchNext()
      const played = await this.playAudio(item.blob)
      if (!played && generation === this.generation) {
        this.fallback = true
        this._notifyState()
        await this.speakWithBrowser(item.text)
      }
      if (generation !== this.generation) return
      this.isPlaying = false
      this._notifyState()
      if (!this.stopped) this._drainPlayback()
    } else if (item.error) {
      // Fallback to browser TTS
      this.fallback = true
      this.isPlaying = true
      this._notifyState()
      this.queue.shift()
      await this.speakWithBrowser(item.text)
      if (generation !== this.generation) return
      this.isPlaying = false
      this._notifyState()
      if (!this.stopped) this._drainPlayback()
    }
  }

  async pumpQueue() {
    // Legacy method — delegates to new parallel pipeline
    this._prefetchNext()
    this._drainPlayback()
  }

  stop() {
    this.buffering=false
    this.playingStream?.abort()
    this.playingStream=null
    for (const item of this.queue) item.cancel?.abort()
    this.output=null
    this.fallback = false
    this.generation++
    this.stopped = true
    this.queue = []
    
    if (this.activeFetchController) {
      try { this.activeFetchController.abort() } catch {}
      this.activeFetchController = null
    }

    if (this.activeAudio) {
      try {
        this.activeAudio.pause()
        this.activeAudio.currentTime = 0
        this.activeAudio.src = ''
      } catch {}
      if (this.activeAudioUrl) { try { URL.revokeObjectURL(this.activeAudioUrl) } catch {} }
      this.activeAudio = null
      this.activeAudioUrl = null
    }

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }


    this.isPlaying = false
    this.isFetching = false
    this._notifyState()
  }
}

// Create singleton instance
const tts = new TTSService()

export default tts
export { TTS_PROVIDERS }
