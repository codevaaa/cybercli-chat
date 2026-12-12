import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { CompanionActivity } from '../shared/contracts.js'
import { createCompanionRig } from './companionRig.js'
import { petShapes, type PetShape } from '../shared/pets.js'

interface CompanionModel3DProps {
  activity: CompanionActivity
  onFallback: () => void
  variant?: PetShape
  color?: string
  preview?: boolean
}

// One WebGL context per Electron window, including when the entire pet gallery is visible.
// Copy the completed frame immediately so each card keeps its image between frames.
let renderer: THREE.WebGLRenderer | undefined
let cleanup: number | undefined
const consumers = new Set<() => void>()
function onContextLost(event: Event) {
  event.preventDefault()
  for (const fallback of consumers) fallback()
}
function release(fallback: () => void) {
  consumers.delete(fallback)
  if (consumers.size || !renderer) return
  // A colour edit or a Strict Mode remount can immediately reclaim the renderer.
  cleanup = window.setTimeout(() => {
    if (consumers.size || !renderer) return
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
    renderer.dispose()
    renderer.forceContextLoss()
    renderer = undefined
  }, 200)
}
function acquire(fallback: () => void) {
  window.clearTimeout(cleanup)
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true, powerPreference:'low-power' })
    renderer.setClearColor(0, 0)
    renderer.domElement.addEventListener('webglcontextlost', onContextLost)
  }
  consumers.add(fallback)
  return renderer
}

export default function CompanionModel3D({ activity, onFallback, variant='bot', color, preview=false }: CompanionModel3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activityRef = useRef(activity)
  const colorRef = useRef(color)
  const requestFrame = useRef<() => void>(() => {})
  const fallbackRef = useRef(onFallback)

  useEffect(() => { fallbackRef.current = onFallback }, [onFallback])
  useEffect(() => { activityRef.current = activity; requestFrame.current() }, [activity])
  useEffect(() => { colorRef.current = color; requestFrame.current() }, [color])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const surface = canvas.getContext('2d')
    if (!surface) { fallbackRef.current(); return }
    let disposed = false
    let frame: number | undefined
    let timer: number | undefined
    const cancel = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      frame = timer = undefined
    }
    const fallback = () => {
      if (disposed) return
      disposed = true
      cancel()
      fallbackRef.current()
    }

    let gpu: THREE.WebGLRenderer
    try { gpu = acquire(fallback) }
    catch { fallback(); return }
    const rig = createCompanionRig(variant)
    let tint = colorRef.current
    rig.tint(tint)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const phase = petShapes.indexOf(variant) * 1.21
    let inView = false
    let size = 0
    let time = phase
    let last = performance.now()
    let highlighted = false

    function request() {
      if (disposed || !inView || !size || document.hidden || frame !== undefined) return
      window.clearTimeout(timer)
      frame = requestAnimationFrame(draw)
    }
    function draw(now:number) {
      frame = undefined
      if (disposed || !inView || !size || document.hidden) return
      time += Math.min(.2,Math.max(0, now-last)/1000)
      last = now
      if (tint !== colorRef.current) {
        tint=colorRef.current
        rig.tint(tint)
      }
      rig.pose(activityRef.current, reduced.matches ? 0 : time)
      try {
        if (gpu.domElement.width !== size) gpu.setSize(size, size, false)
        gpu.render(rig.scene, rig.camera)
        surface!.clearRect(0,0,size,size)
        surface!.drawImage(gpu.domElement,0,0)
      } catch { fallback(); return }
      if (!reduced.matches) {
        const fps = preview && !highlighted ? 9 : activityRef.current==='idle' ? 24 : 30
        timer = window.setTimeout(request, Math.max(0, 1000/fps - (performance.now()-now) - 8))
      }
    }
    const resize = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect
      size = Math.min(preview ? 224 : 448, Math.round(Math.min(width,height)*Math.min(2,Math.max(1.5,window.devicePixelRatio))))
      if (size > 0) {
        canvas.width = canvas.height = size
        request()
      } else cancel()
    })
    const visibility = () => {
      if (document.hidden || !inView) cancel()
      else { last = performance.now(); request() }
    }
    const intersection = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; visibility() })
    const enter = () => { highlighted=true; request() }
    const leave = () => { highlighted=false }
    resize.observe(canvas)
    intersection.observe(canvas)
    document.addEventListener('visibilitychange', visibility)
    reduced.addEventListener('change',request)
    canvas.addEventListener('pointerenter',enter)
    canvas.addEventListener('pointerleave',leave)
    requestFrame.current = request
    return () => {
      disposed = true
      requestFrame.current = () => {}
      cancel()
      intersection.disconnect()
      resize.disconnect()
      document.removeEventListener('visibilitychange',visibility)
      reduced.removeEventListener('change',request)
      canvas.removeEventListener('pointerenter',enter)
      canvas.removeEventListener('pointerleave',leave)
      rig.dispose()
      release(fallback)
    }
  }, [variant,preview])

  return <canvas ref={canvasRef} className="companion-model-canvas" aria-hidden="true"
    style={{display:'block',width:'100%',height:'100%',objectFit:'contain'}}/>
}
