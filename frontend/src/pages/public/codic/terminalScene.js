import {
  CanvasTexture, CatmullRomCurve3, DirectionalLight, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera,
  PlaneGeometry, Scene, SRGBColorSpace, TubeGeometry, Vector3, WebGLRenderer,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// The screen, indicator lamps and keycaps are separate moving parts. The whole
// assembly shares one camera and a single transparent canvas.
export function startTerminal(canvas, context) {
  const renderer = new WebGLRenderer({ canvas, context, alpha: true })
  const scene = new Scene()
  const camera = new OrthographicCamera(-3.9, 3.9, 3.2, -3.2, .1, 50)
  camera.position.set(5.5, 5.25, 11)
  camera.lookAt(0, 1.65, 0)
  scene.add(new HemisphereLight('#fff7eb', '#bc98c1', 1.36))
  function light(color, strength, x, y, z) {
    const lamp = new DirectionalLight(color, strength)
    lamp.position.set(x, y, z)
    scene.add(lamp)
  }
  light('#ffebda', 2.35, -3, 5, 4)
  light('#e2ecff', 2.2, 3, 3, -5)
  light('#ff8444', 1.1, -5, 1, -2)

  function add(parent, item, x, y, z) {
    item.position.set(x, y, z)
    parent.add(item)
    return item
  }
  const enamel = color => new MeshStandardMaterial({ color, roughness: .47 })
  const ceramic = enamel('#e7dfca')
  const shade = enamel('#b4aa9d')
  const ink = enamel('#262430')
  const graphite = enamel('#48444b')
  const orange = enamel('#ff6838')
  const led = new MeshBasicMaterial({ color: '#ff733e' })
  const geometryCache = new Map()
  function box(parent, mat, x, y, z, w, h, d, r = .03) {
    const key = [w, h, d, r].join(':')
    if (!geometryCache.has(key)) geometryCache.set(key, new RoundedBoxGeometry(w, h, d, 3, r))
    return add(parent, new Mesh(geometryCache.get(key), mat), x, y, z)
  }
  function cable(parent, mat, points, radius) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)))
    add(parent, new Mesh(new TubeGeometry(path, 56, radius, 10, false), mat), 0, 0, 0)
  }
  function drawing(width, height) {
    const surface = document.createElement('canvas')
    surface.width = width
    surface.height = height
    const map = new CanvasTexture(surface)
    map.colorSpace = SRGBColorSpace
    return { ctx: surface.getContext('2d'), map }
  }
  const root = add(scene, new Group(), -.08, .08, 0)
  const monitor = add(root, new Group(), -.26, 0, -.65)
  const shadow = drawing(256, 256)
  const gradient = shadow.ctx.createRadialGradient(128, 128, 3, 128, 128, 128)
  gradient.addColorStop(0, '#070508ff')
  gradient.addColorStop(.56, '#070508bb')
  gradient.addColorStop(1, '#07050800')
  shadow.ctx.fillStyle = gradient
  shadow.ctx.fillRect(0, 0, 256, 256)
  const darken = new MeshBasicMaterial({ map: shadow.map, transparent: true, depthWrite: false })
  function contact(parent, w, d, y, z = 0) {
    add(parent, new Mesh(new PlaneGeometry(w, d), darken), 0, y, z).rotation.x = -Math.PI / 2
  }
  contact(monitor, 6.6, 5, -.04)
  box(monitor, ink, 0, .13, 0, 3.6, .26, 2.35, .115)
  box(monitor, shade, 0, .29, 0, 3.88, .29, 2.66, .13)
  box(monitor, graphite, 0, .48, 0, 3.55, .2, 2.42, .08)
  box(monitor, orange, 0, 2.16, -.76, 4.04, 3.22, 1.27, .26)
  box(monitor, graphite, 0, 2.16, -.15, 4.1, 3.26, .25, .11)
  box(monitor, ceramic, 0, 2.16, .61, 4.19, 3.35, 1.45, .25)
  // Rear and side cooling slots.
  for (let i = 0; i < 14; i++) {
    box(monitor, ink, (i - 6.5) * .218, 3.77, -.85, .1, .018, .57, .009)
  }
  for (let i = 0; i < 8; i++) {
    box(monitor, ink, 2.02, 1.18 + i * .17, -.81, .02, .078, .68, .01)
  }
  box(monitor, shade, 0, 2.41, 1.304, 3.79, 2.44, .17, .085)
  box(monitor, graphite, 0, 2.41, 1.365, 3.68, 2.33, .235, .111)
  box(monitor, ink, 0, 2.41, 1.43, 3.54, 2.2, .26, .13)
  const glass = drawing(680, 408)
  const screen = new MeshBasicMaterial({ map: glass.map, transparent: true })
  add(monitor, new Mesh(new PlaneGeometry(3.36, 2.016), screen), 0, 2.41, 1.562)
  const badge = drawing(340, 90)
  badge.ctx.fillStyle = '#36343c'
  badge.ctx.font = 'bold 75px monospace'
  badge.ctx.fillText('CODIC', 12, 72)
  add(monitor, new Mesh(new PlaneGeometry(1.16, .31), new MeshBasicMaterial({map: badge.map, transparent: true})), -1.18, .9, 1.344)
  box(monitor, ink, .95, .9, 1.34, 1.25, .12, .055)
  box(monitor, led, 1.74, .9, 1.34, .125, .125, .05)
  box(monitor, orange, 2.095, 2.84, .35, .12, .45, .25, .05)
  cable(root, orange, [[1.58,.37,-1.85],[2.38,.29,-1.86],[2.8,.12,-1.15],[2.5,.1,-.32],[2.72,.08,.21],[2.78,.09,1.16],[2.34,.1,1.42]], .06)
  const mouse = add(root, new Group(), 2.26, 0, 1.82)
  mouse.rotation.y = .18
  contact(mouse, 1.36, 2, 0)
  box(mouse, graphite, 0, .09, 0, .63, .17, .96, .078)
  box(mouse, ceramic, 0, .21, 0, .65, .31, .98, .15)
  box(mouse, orange, 0, .368, -.15, .094, .065, .226)
  const board = add(root, new Group(), -.52, 0, 1.98)
  board.rotation.x = .115
  contact(board, 6.24, 2.62, -.042)
  box(board, graphite, 0, .126, 0, 4.48, .21, 1.57, .094)
  box(board, shade, 0, .245, 0, 4.56, .2, 1.64, .098)
  box(board, ink, 0, .34, 0, 4.23, .09, 1.38)
  const keys = []
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      const space = row === 3 && col === 3
      const key = (row === 0 && col === 0) || (row === 2 && col === 12) ? orange
        : col === 12 || col === 0 || (row === 3 && !space) ? graphite : ceramic
      keys.push(box(board, key, (col - 6 + (space ? 3 : 0)) * .322, .45, (row - 1.5) * .33, space ? 2.23 : .29, .21, .29, .048))
      if (space) col += 6
    }
  }

  // Low-resolution phosphor display, redrawn only when its contents change.
  let previous = ''
  function drawFace(eyes, message) {
    const { ctx, map } = glass
    const stamp = eyes + message
    if (stamp === previous) return
    previous = stamp
    ctx.clearRect(0, 0, 680, 408)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(0, 0, 680, 408, 45)
    ctx.clip()
    const tint = ctx.createLinearGradient(0, 0, 680, 408)
    tint.addColorStop(0, '#38343b')
    tint.addColorStop(.48, '#16151c')
    tint.addColorStop(1, '#29202a')
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, 680, 408)
    ctx.fillStyle = '#ffffff12'
    for (let x = 6; x < 680; x += 12) for (let y = 6; y < 408; y += 12) ctx.fillRect(x, y, 2, 2)
    ctx.fillStyle = '#ffb585'
    ctx.shadowColor = '#ff815d'
    ctx.shadowBlur = 22
    if (message) {
      ctx.font = 'bold 116px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(message, 340, 238)
    } else {
      for (const x of [208, 428]) {
        ctx.beginPath()
        ctx.roundRect(x, 165 - eyes / 2, 44, eyes, 16)
        ctx.fill()
      }
      for (let i = 0; i < 7; i++) ctx.fillRect(270 + i * 20, 276 - Math.max(0, Math.abs(i - 3) - 1) * 20, 20, 20)
      ctx.fillStyle = '#ff754f'
      for (const x of [136, 468]) for (let i = 0; i < 3; i++) ctx.fillRect(x + i * 28, 232, 16, 25)
    }
    ctx.restore()
    map.needsUpdate = true
  }
  let frame, last = 0, t = 0, nod = 0, x = 0, y = 0, paused = false, visible = true
  const greetings = ['> hello', '/swarm', '{ ... }', '✓ done']
  let index = -1
  function paint() {
    const sin = Math.sin
    root.rotation.y = -.025 + sin(t * .6) * .08 + x * .22
    monitor.rotation.x = -.025 + .018 * sin(t * 1.8) + y * .055 - Math.max(0, nod - 1) * .28
    led.color.set(nod ? '#9eeabb' : '#ff733e')
    const current = Math.floor(t * 5)
    keys.forEach((key, i) => { key.position.y = .45 - ((current * 7) % keys.length === i ? .078 : 0) })
    drawFace(t % 4.1 > 3.95 ? 12 : 100, nod ? greetings[index] : '')
    renderer.render(scene, camera)
  }
  function animate(now) {
    if (now - last >= 32) {
      const dt = Math.min(.08, (now - last) / 1000)
      last = now
      t += dt
      nod = Math.max(0, nod - dt)
      paint()
    }
    frame = requestAnimationFrame(animate)
  }
  function schedule() {
    cancelAnimationFrame(frame)
    if (!paused && visible) frame = requestAnimationFrame(animate)
  }
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  })
  visibility.observe(canvas)
  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio))
    renderer.setSize(width, height, false)
    camera.right = Math.max(4.25, 3.4 * width / height)
    camera.left = -camera.right
    camera.top = camera.right * height / width
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    paint()
  })
  resize.observe(canvas)
  return {
    pause(value) { paused = value; schedule() },
    point(u, v) { if (!paused) { x = u; y = v } },
    greet() {
      if (!paused || !nod) index = (index + 1) % greetings.length
      nod = paused && nod ? 0 : 1.34
      paint()
    },
    dispose() {
      cancelAnimationFrame(frame)
      visibility.disconnect()
      resize.disconnect()
      const materials = new Set()
      const geometries = new Set()
      scene.traverse(obj => {
        if (obj.isMesh) {
          geometries.add(obj.geometry)
          materials.add(obj.material)
        }
      })
      for (const geometry of geometries) geometry.dispose()
      for (const mat of materials) { mat.map?.dispose(); mat.dispose() }
      renderer.dispose()
    },
  }
}
