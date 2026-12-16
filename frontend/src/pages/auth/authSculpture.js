import { AmbientLight, DirectionalLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, TorusKnotGeometry, WebGLRenderer } from 'three'

export function createSculpture(host, paused) {
  const renderer = new WebGLRenderer({ alpha:true, antialias:true, powerPreference:'low-power' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  const scene = new Scene()
  const camera = new PerspectiveCamera(35,1,0.1,40)
  camera.position.z = 7.3
  // The knot is machined into narrow ribs along its arc. Reuse one mesh and material.
  const segments = 1152
  const radial = 32
  const geometry = new TorusKnotGeometry(1,0.37,segments,radial,2,3)
  const position = geometry.attributes.position
  for (let i=0;i<=segments;i++) {
    const amount = 0.022 * Math.cos(i*Math.PI/4)
    for (let j=0;j<=radial;j++) {
      const k = i*(radial+1)+j
      const normal = geometry.attributes.normal
      position.setXYZ(k, position.getX(k)+amount*normal.getX(k),position.getY(k)+amount*normal.getY(k),position.getZ(k)+amount*normal.getZ(k))
    }
  }
  geometry.computeVertexNormals()
  const material = new MeshStandardMaterial({color:0xe97e52,metalness:.33,roughness:.36})
  const knot = new Mesh(geometry,material)
  const main = new DirectionalLight(0xffe9cb,4.1)
  main.position.set(-2,4,1)
  const rim = new DirectionalLight(0xffb098,5.4)
  rim.position.set(3,1,-4)
  scene.add(knot,main,rim,new AmbientLight(0xffcbbe,0.65))
  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden','true')
  host.prepend(canvas)
  let t = 0, last = 0, frame = 0, x=0, y=0
  const draw = () => {
    knot.rotation.set(.29+Math.sin(t*.6)*.15+y, .16+Math.cos(t*.4)*.18+x,t*.17-.53)
    renderer.render(scene,camera)
  }
  const resize = () => {
    const side=Math.min(host.clientWidth,host.clientHeight)
    if(side>0){ renderer.setSize(side,side,false); draw() }
  }
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  const point = e => {
    if(paused.current) return
    const rect=host.getBoundingClientRect()
    x=(e.clientX-rect.left-rect.width/2)*.0007
    y=(e.clientY-rect.top-rect.height/2)*.0007
  }
  host.addEventListener('pointermove',point)
  const tick = now => {
    if(!paused.current && host.clientHeight && now-last>=33) {
      t+=Math.min(now-last,50)/1000
      draw()
      last=now
    }
    frame=requestAnimationFrame(tick)
  }
  resize()
  frame=requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    host.removeEventListener('pointermove',point)
    observer.disconnect()
    canvas.remove()
    geometry.dispose()
    material.dispose()
    renderer.dispose()
  }
}
