import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { CompanionActivity } from '../shared/contracts.js'
import { builtInPets, type PetShape } from '../shared/pets.js'

type Position = [number, number, number]
const sides = [-1, 1]
const { sin, cos, PI } = Math
const { clamp, lerp, smoothstep } = THREE.MathUtils

/** Build a toy in local space with its face toward +Z. Each moving part pivots around its joint. */
export function createCompanionRig(variant: PetShape) {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1.34, 1.34, 1.34, -1.34, .1, 20)
  camera.position.set(0, .7, 8)
  camera.lookAt(0, 0, 0)
  const sky = new THREE.HemisphereLight('#fff7f0', '#c2bfdc', 1.35)
  const sun = new THREE.DirectionalLight('#fff7e6', 2.25)
  sun.position.set(-3, 5, 4)
  const rim = new THREE.DirectionalLight('#c0e5ff', 3.7)
  rim.position.set(2, 3, -4)
  scene.add(sky, sun, rim)

  const defaultColor = builtInPets.find(p=>p.variant===variant)!.color
  const enamel = (value: THREE.ColorRepresentation, roughness=.65) => new THREE.MeshStandardMaterial({color:value, roughness})
  const shell = enamel(defaultColor)
  const light = enamel(defaultColor)
  const dark = enamel(defaultColor)
  const pearl = new THREE.Color('#fff5f5')
  function tint(color?: string) {
    shell.color.set(color && /^#[a-f\d]{6}$/i.test(color) ? color : defaultColor)
    light.color.copy(shell.color).lerp(pearl,.28)
    dark.color.copy(shell.color).multiplyScalar(.42)
  }
  tint()
  const ink = enamel('#191a2b',.24)
  const blush = enamel('#ff8994')
  const cream = enamel('#fff2cf')
  const gold = enamel('#ffb638')
  const glint = new THREE.MeshBasicMaterial({color:'#fffefb'})
  const digital = new THREE.MeshBasicMaterial({color:'#71faff'})
  const sphere = new THREE.SphereGeometry(1, 24, 16)

  function group(parent:THREE.Object3D, x=0, y=0, z=0) {
    const pivot = new THREE.Group()
    pivot.position.set(x,y,z)
    parent.add(pivot)
    return pivot
  }
  function mesh(parent:THREE.Object3D, geometry:THREE.BufferGeometry, material:THREE.Material, position:Position) {
    const part = new THREE.Mesh(geometry, material)
    part.position.set(...position)
    parent.add(part)
    return part
  }
  function oval(parent:THREE.Object3D, material:THREE.Material, x:number, y:number, z:number, w:number, h=w, d=w) {
    const part = mesh(parent,sphere,material,[x,y,z])
    part.scale.set(w,h,d)
    return part
  }
  function box(parent:THREE.Object3D, material:THREE.Material, at:Position, size:Position, radius:number) {
    return mesh(parent,new RoundedBoxGeometry(...size, 3, radius),material,at)
  }
  function line(parent:THREE.Object3D, material:THREE.Material, radius:number, ...points:Position[]) {
    const curve = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)))
    return mesh(parent,new THREE.TubeGeometry(curve, 16, radius, 8, false),material,[0,0,0])
  }

  const bot = variant === 'bot', owl = variant === 'owl', sprout = variant === 'sprout', octopus = variant === 'octopus'
  const body = group(scene)
  const head = group(body,0,octopus ? .04 : .2)
  const crown = group(head)
  const shadow = mesh(scene,new THREE.PlaneGeometry(2.2,.32),new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:'varying vec2 v; void main(){v = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:'varying vec2 v; void main(){gl_FragColor=vec4(0.04,0.03,0.12,0.36*pow(max(0.0,1.0-dot(v,v)),2.0));}'
  }),[0,-1.075,-.18])
  // A soft, scalloped helmet, inset glass and a sprung antenna.
  if (bot) {
    box(head,shell,[0,0,0],[1.67,1.23,1.14],.47)
    box(head,dark,[0,-.035,.36],[1.49,.97,.66],.31)
    box(head,ink,[0,-.03,.415],[1.40,.88,.65],.31)
    for (const side of sides) {
      oval(head,dark,side*.8,-.04,.02,.16,.24,.23)
      oval(head,light,side*.87,-.035,.085,.13,.18,.17)
      oval(head,cream,side*.944,-.035,.165,.048,.08,.044)
    }
    line(crown,dark,.039,[.08,.53,0],[.13,.74,0],[.285,.81,0])
    oval(crown,gold,.31,.81,0,.132)
    oval(crown,glint,.269,.86,.106,.035)
    oval(body,shell,0,-.54,0,.46,.445,.38)
    box(body,light,[0,-.575,.28],[.48,.34,.23],.105)
    line(body,dark,.026,[-.124,-.519,.397],[-.046,-.575,.399],[-.124,-.631,.397])
    box(body,dark,[.067,-.619,.399],[.12,.046,.03],.012)
  } else if (octopus) {
    oval(head,shell,0,.038,0,.855,.846,.732)
    for (const side of sides) {
      oval(head,light,side*.64,.45,.31,.107,.085,.071)
      oval(head,light,side*.5,.566,.36,.052)
      oval(head,dark,side*.84,.015,-.04,.23,.15,.23).rotation.z=side*.55
    }
    oval(head,light,-.244,.667,.431,.156,.057,.052).rotation.z=.34
    oval(head,light,-.045,.706,.428,.039)
  } else if (owl) {
    oval(body,shell,0,-.357,0,.69,.645,.55)
    oval(body,cream,0,-.47,.345,.504,.477,.217)
    for(let i=0;i<3;i++) {
      const x=(i-1)*.21
      line(body,gold,.027,[x-.065,-.59,.53],[x,-.638,.547],[x+.065,-.59,.53])
    }
    oval(head,shell,0,.011,0,.866,.689,.611)
    for (const side of sides) {
      oval(crown,dark,side*.507,.477,0,.228,.395,.199).rotation.z=-side*.62
      oval(crown,shell,side*.49,.456,.058,.193,.353,.17).rotation.z=-side*.62
      oval(head,cream,side*.334,-.02,.399,.408,.446,.268)
      oval(head,dark,side*.335,.026,.58,.266,.27,.112)
    }
    oval(head,gold,0,-.158,.663,.105,.14,.12)
  } else if (sprout) {
    oval(head,cream,0,-.075,0,.815,.639,.66)
    line(crown,dark,.04,[0,.49,0],[.017,.66,0],[-.067,.82,0])
    for (const side of sides) {
      const leaf = group(crown,side*.04,.62,0)
      leaf.rotation.z=-side*(side<0?1.12:.87)
      oval(leaf,side<0?shell:light,0,.303,0,.18,.36,.125)
      line(leaf,dark,.013,[0,.07,.076],[0,.25,.13],[0,.46,.116])
      oval(head,shell,side*.693,-.29,.09,.182,.327,.214).rotation.z=side*.36
    }
    mesh(body,new THREE.CylinderGeometry(.544,.394,.56,32),shell,[0,-.698,0])
    mesh(body,new THREE.CylinderGeometry(.59,.581,.155,32),dark,[0,-.473,0])
    oval(body,cream,0,-.72,.466,.1,.1,.035)
  }

  const tentacles: THREE.Group[] = []
  if(octopus) {
    // Six lower arms plus two independently articulated hands.
    for(let i=0;i<6;i++) {
      const angle = i * PI / 3 - PI / 2
      const tentacle=group(body,sin(angle)*.42,-.516,cos(angle)*.4)
      tentacle.rotation.y=angle
      line(tentacle,shell,.16,[0,.03,-.05],[0,-.327,.163],[0,-.349,.389],[0,-.261,.488])
      oval(tentacle,light,0,-.26,.488,.16)
      oval(tentacle,cream,0,-.239,.616,.081,.074,.05)
      tentacles.push(tentacle)
    }
  } else {
    for(const side of sides) {
      oval(body,owl?gold:dark,side*.254,-.94,.052,.205,.182,.258)
      oval(body,owl?gold:light,side*.267,-.968,.204,.192,.136,.2)
    }
  }
  const arms = sides.map(side=>{
    const arm = group(body,side*(octopus?.712:owl?.555:sprout?.532:.433),octopus?-.325:-.355,owl?.23:.05)
    oval(arm,owl?dark:shell,0,-.18,0,owl?.181:.14,.29,.162)
    if(owl) {
      for(let i=-1;i<=1;i++) oval(arm,shell,i*.094,-.37,.055,.08,i===0?.17:.135,.102)
    } else oval(arm,light,0,-.393,.027,.145,.151,.155)
    return arm
  })

  const eyes = sides.map(side=>{
    const x=side*(owl?.332:bot?.286:.315)
    const eye=group(head,x,owl?.02:bot?.018:-.012,owl?.692:bot?.75:sprout?.579:.689)
    eye.rotation.y=side*(bot?.08:.272)
    const iris=group(eye)
    oval(iris,bot?digital:ink,0,0,0,bot?.069:owl?.2:.094,bot?.127:owl?.215:.134,owl?.088:.052)
    if(!bot) {
      oval(iris,glint,owl?-.066:-.027,owl?.074:.047,owl?.084:.05,owl?.054:.028)
      if(owl) oval(iris,glint,.089,-.06,.081,.023)
    }
    const smile = line(eye,bot?digital:ink,.034,[-.113,-.034,.067],[0,.036,.081],[.113,-.034,.067])
    const cheek=oval(head,blush,side*(owl?.454:bot?.437:.477),owl?-.232:-.155,bot?.704:owl?.629:octopus?.589:.507,.091,.048,.032)
    cheek.rotation.y=side*.46
    return {eye,iris,smile}
  })
  const mouth = group(head,0,-.139,bot?.753:octopus?.731:.66)
  if (!owl) line(mouth,bot?digital:ink,.021,[-.081,.01,0],[0,-.036,.01],[.081,.01,0])
  const laptop = group(body,.145,-.822,.712)
  const metal = enamel('#404573',.38)
  laptop.rotation.y=-.24
  box(laptop,ink,[0,0,-.07],[1.11,.089,.707],.041)
  const lid=group(laptop,0,.015,.247)
  lid.rotation.x=.24
  box(lid,metal,[0,.31,0],[1.12,.649,.084],.04)
  line(lid,digital,.031,[-.096,.411,.05],[.018,.316,.05],[-.096,.221,.05])
  box(lid,digital,[.119,.22,.05],[.155,.057,.03],.012)
  const sparks = [-1,1,0].map((side,i)=>{
    const star = group(body,side*.958,i===2?.953:.6,.1)
    oval(star,glint,0,0,0,.034,.136,.025)
    oval(star,glint,0,0,0,.108,.032,.025)
    return star
  })

  let last: CompanionActivity | null = null
  let started = 0
  let previousTime = 0
  let typing = 0
  function pose(activity: CompanionActivity, time:number) {
    const delta = time-previousTime
    const blend = !last || delta<=0 ? 1 : 1-Math.exp(-delta*13)
    previousTime=time
    if(activity!==last) { started=time; last=activity }
    const elapsed=time-started
    const working=activity==='working', thinking=activity==='thinking', happy=activity==='completed'
    const waiting=activity==='approval', sad=activity==='error', asleep=activity==='cancelled'
    typing=lerp(typing,working?1:0,blend)
    const wave=waiting?1:smoothstep(sin(time*1.057),.82,.985)
    const bounce=happy ? Math.abs(sin(Math.min(elapsed,1.15)*PI*2/1.15)) * clamp(1.15-elapsed,0,1) : 0
    const pulse=sin(time*(working?5:2.45))
    body.position.y=(octopus?.047:.025)*pulse+.126*bounce
    body.rotation.y=-.122+.109*sin(time*.978)
    body.rotation.z=happy?.073*sin(time*6):.028*sin(time*1.96)
    shadow.scale.x=1-bounce*.36
    head.position.y=octopus?.04+.126*typing:.2
    head.rotation.x=lerp(head.rotation.x,working?.132+.023*pulse:thinking?-.097:sad||asleep?.185:.025*sin(time*1.92),blend)
    head.rotation.z=lerp(head.rotation.z,sad?-.121:waiting?.139:thinking?.13*cos(time*2.1):.031*sin(time*1.41),blend)
    head.rotation.y=thinking?.18*sin(time*2.64):.067*cos(time*1.38)
    crown.rotation.z=.057*sin(time*2.274+.31)
    // A brief natural blink followed by a second blink on alternating cycles.
    const phase=time%7.33
    const blink=clamp(Math.min(Math.abs(phase-2.26),Math.abs(phase-5.75),Math.abs(phase-6.02))*9,.072,1)
    for(const {eye,iris,smile} of eyes) {
      smile.visible=happy || sad
      smile.rotation.z=sad?PI:0
      iris.visible=!smile.visible
      iris.scale.y=asleep?.11:blink*(waiting?1.14:1)
      eye.position.y=(owl?.02:bot?.018:-.012)+(working?-.044:thinking?.051:0)
    }
    mouth.rotation.z=sad?PI:0
    digital.color.set(sad?'#ff9a82':waiting?'#ffe88c':'#76fcff')
    laptop.visible=typing>.02
    laptop.position.y=-.893+.007*sin(time*8.22)
    laptop.scale.setScalar(typing*(octopus?.871:1))
    arms.forEach((arm,i)=>{
      const side=sides[i]
      const lift=happy?1:(!working && !thinking && i===1 ? wave : 0)
      arm.rotation.order='ZXY'
      arm.rotation.x=lerp(-.182,-1.25+side*.16*sin(time*12),typing)
      arm.rotation.z=lerp(arm.rotation.z,side*(working?-.398:lerp(.42+.092*sin(time*2.43),2.231+.19*sin(time*10.2),lift)),blend)
      arm.position.y=lerp(octopus?-.325:-.355,-.49,typing)
    })
    tentacles.forEach((part,i)=>{part.rotation.x=.157*sin(time*3.51+i*.912)})
    sparks.forEach((part,i)=>{
      part.visible=happy || thinking || (waiting && i===0)
      part.position.y=(i===2?1.089:.664)+.081*sin(time*4+i)
      part.rotation.z=.24*sin(time*3+i)
      part.scale.setScalar((thinking?.51:1)*(.772+.22*cos(time*4+i)))
    })
  }
  function dispose() {
    const resources = new Set<THREE.BufferGeometry | THREE.Material>()
    scene.traverse(part=>{
      if(part instanceof THREE.Mesh) {
        resources.add(part.geometry)
        resources.add(part.material)
      }
    })
    for (const resource of resources) resource.dispose()
  }
  return {scene, camera, pose, tint, dispose}
}
