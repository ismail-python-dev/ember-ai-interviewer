import * as THREE from 'three'

/**
 * Two particle systems share one motion field.
 *   threads: a flame of fine strands, which untangles into five lines while EmberAI is thinking
 *   letters: real words from the page, which break into sparks (burst) or are built from them (form)
 */
export type Mood = 'idle' | 'asking' | 'listening' | 'thinking' | 'resting'

const FIELD = /* glsl */ `
attribute vec4 aRand;
uniform float uFlow, uGather, uFlare, uAspect, uPixel, uSide, uDim;
uniform vec2 uMouse;
varying float vAlpha, vHeat;
const float TAU=6.28318;

// xy = position on screen, z = depth from -1 (far) to 1 (near), w = brightness
vec4 flame(vec4 r){
  float s=fract(r.x+uFlow*(.022+.012*fract(r.w*57.)));
  float strand=floor(r.z*3.), thread=floor(r.w*18.)/18.;
  float open=mix(.05,.36,smoothstep(0.,.85,s))*(1.+.28*sin(s*5.-uFlow*.55))*(1.+uFlare*.3);
  float a=strand*TAU/3.+s*5.2-uFlow*.38+thread*1.25;
  float x=.13*sin(s*3.1+uFlow*.23)+.05*sin(s*7.-uFlow*.37)+cos(a)*open;
  x+=(uMouse.x*.5-.2)*.1*s;
  float narrow=1.-smoothstep(.8,1.3,uAspect);
  float scale=mix(1.67/uAspect,.95,narrow);
  vec2 p=vec2(uSide+x*scale,-1.2+s*2.4+sin(a)*.05);
  float ends=smoothstep(0.,.12,s)*smoothstep(1.,.72,s);
  return vec4(p,sin(a),ends*mix(1.,.34,narrow));
}
// Thinking: tangled words come in from the left, pass through one point, and leave as five lines (scores 1 to 5).
vec4 sort(vec4 r){
  float s=fract(r.x+uFlow*(.034+.014*fract(r.w*57.)));
  float x=-1.12+s*2.24;
  float n=(floor(r.w*44.)+.5)/22.-1.;
  float in_=max(-x,0.), out_=max(x,0.);
  float tangle=n*pow(in_,1.25)*.52+(sin(x*5.5+n*7.+uFlow*.8)*.13+sin(x*11.-n*13.+uFlow*.5)*.05)*smoothstep(0.,.55,in_);
  float level=floor(r.z*5.)-2.;
  float lines=level*.15*smoothstep(0.,.5,out_)+n*.011+sin(x*4.-uFlow*1.1+level*.9)*.014*smoothstep(0.,.4,out_);
  float focus=exp(-x*x*26.);
  float fit=mix(.62,1.,smoothstep(.6,1.3,uAspect));
  vec2 p=vec2(x,.2+(x<0.?tangle+n*.011:lines)*fit);
  float depth=x<0.?.15+.55*sin(n*9.+x*4.+uFlow*.5):.5;
  return vec4(p,mix(depth,1.,focus),smoothstep(0.,.14,s)*smoothstep(1.,.84,s)*(1.-focus*.45)*mix(1.,mix(.3,.85,smoothstep(.6,1.3,uAspect)),smoothstep(-.1,.2,x)));
}
vec4 field(vec4 r){
  float g=smoothstep(r.y*.5,.5+r.y*.5,uGather);
  vec4 f=mix(flame(r),sort(r),g);
  float mid=sin(g*3.1416);
  f.xy+=mid*.16*vec2(sin(r.w*40.+f.y*4.),cos(r.z*40.+f.x*4.));
  // the cursor parts the threads
  vec2 d=(f.xy-uMouse)*vec2(uAspect,1.); float l=length(d)+.001;
  f.xy+=d/l*vec2(1./uAspect,1.)*.09*exp(-l*l*22.);
  return f;
}`

const THREAD_VERTEX = FIELD + /* glsl */ `
void main(){
  vec4 f=field(aRand);
  float loose=step(.982,fract(aRand.y*91.7));               // a few sparks escape the threads
  float s=fract(aRand.x+uFlow*.03);
  vec2 stray=vec2(aRand.z*2.2-1.1+sin(uFlow*.4+aRand.w*30.)*.05,-1.15+s*2.3);
  float quiet=mix(.16,1.,smoothstep(-.1,.3,stray.x));
  f=mix(f,vec4(stray,aRand.w*2.-1.,quiet*smoothstep(1.,.7,s)),loose*(1.-uGather*.8));
  float near=f.z*.5+.5, tw=.75+.25*sin(uFlow*2.+aRand.w*90.);
  vAlpha=f.w*uDim*tw*mix(.2+.8*near*near,.6,loose)*(1.+uFlare*.5);
  vHeat=clamp(near*.75+uFlare*.25-(f.y+.4)*.16*(1.-uGather),0.,mix(1.,.72,loose));
  gl_PointSize=uPixel*(mix(1.7,3.2,near)+loose*(1.5+7.*pow(aRand.w,6.)));
  gl_Position=vec4(f.xy,0.,1.);
}`

const LETTER_VERTEX = FIELD + /* glsl */ `
attribute vec2 aWord;
uniform float uAway, uShow;
void main(){
  vec4 f=field(aRand);
  float e=smoothstep(aRand.y*.45,.55+aRand.y*.45,uAway); e=e*e*(3.-2.*e);
  float mid=sin(e*3.1416);
  vec2 p=mix(aWord,f.xy,e);
  float turn=mid*(.2+aRand.z*.25);
  vec2 c=(p-vec2(0.,.2))*vec2(uAspect,1.);
  c=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*c;
  p=mix(p,c/vec2(uAspect,1.)+vec2(0.,.2),.45);
  p+=mid*.05*vec2(sin(aRand.w*50.),cos(aRand.z*50.));
  vAlpha=uShow*mix(.8,.4*f.w,e)*(1.+mid*.5);
  vHeat=mix(.95,.55,e)-mid*.15;
  gl_PointSize=uPixel*mix(1.7,2.4+mid*1.5,e);
  gl_Position=vec4(p,0.,1.);
}`

const FRAGMENT = /* glsl */ `
varying float vAlpha, vHeat;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  float a=smoothstep(1.,.15,d);
  vec3 c=mix(vec3(.80,.16,.13),vec3(1.,.44,.20),smoothstep(0.,.45,vHeat));
  c=mix(c,vec3(1.,.74,.38),smoothstep(.4,.8,vHeat)); c=mix(c,vec3(1.,.94,.82),smoothstep(.8,1.,vHeat));
  gl_FragColor=vec4(c,a*vAlpha);
}`

type Look = { gather: number; speed: number; flare: number; dim: number; side: number }
const LOOKS: Record<Mood, Look> = {
  idle: { gather: 0, speed: 1, flare: 0.1, dim: 1, side: 0.55 },
  asking: { gather: 0, speed: 1.5, flare: 0.4, dim: 1, side: 0.6 },
  listening: { gather: 0, speed: 0.7, flare: 0, dim: 0.85, side: 0.6 },
  thinking: { gather: 1, speed: 2.4, flare: 0.3, dim: 1, side: 0.5 },
  resting: { gather: 0, speed: 0.5, flare: 0, dim: 0.4, side: 0.97 },
}

type Word = { text: string; rect: DOMRect; font: string }

/** Finds where each word of an element sits on screen. Text areas are copied into a hidden div to measure them. */
function findWords(el: HTMLElement): Word[] {
  const style = getComputedStyle(el)
  const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  let root = el
  let clip: DOMRect | null = null
  if (el instanceof HTMLTextAreaElement) {
    clip = el.getBoundingClientRect()
    root = document.createElement('div')
    for (const p of ['font', 'fontStretch', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing'] as const) root.style[p] = style[p]
    Object.assign(root.style, {
      position: 'fixed', left: `${clip.left}px`, top: `${clip.top - el.scrollTop}px`, width: `${el.clientWidth + 2}px`,
      whiteSpace: 'pre-wrap', overflowWrap: 'break-word', visibility: 'hidden',
    })
    root.textContent = el.value
    document.body.append(root)
  }
  const words: Word[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  while (walker.nextNode()) {
    const node = walker.currentNode
    for (const m of node.textContent!.matchAll(/\S+/g)) {
      range.setStart(node, m.index)
      range.setEnd(node, m.index + m[0].length)
      const rect = range.getBoundingClientRect()
      if (!clip || (rect.top >= clip.top && rect.bottom <= clip.bottom)) words.push({ text: m[0], rect, font })
    }
  }
  if (root !== el) root.remove()
  return words
}

export function createSparks(canvas: HTMLCanvasElement) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()

  const u = {
    uFlow: { value: 40 }, uGather: { value: 0 }, uFlare: { value: 0 }, uDim: { value: 0 }, uSide: { value: 0.55 },
    uAspect: { value: 1 }, uPixel: { value: renderer.getPixelRatio() }, uMouse: { value: new THREE.Vector2(3, 3) },
    uAway: { value: 1 }, uShow: { value: 0 },
  }
  function system(count: number, vertexShader: string) {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    shape.setAttribute('aRand', new THREE.BufferAttribute(new Float32Array(count * 4).map(() => Math.random()), 4))
    const points = new THREE.Points(shape, new THREE.ShaderMaterial({
      uniforms: u, vertexShader, fragmentShader: FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }))
    points.frustumCulled = false
    scene.add(points)
    return points
  }
  const small = Math.min(innerWidth, innerHeight) < 600
  const LETTERS = small ? 6000 : 12000
  const threads = system(small ? 14000 : 32000, THREAD_VERTEX)
  const letters = system(LETTERS, LETTER_VERTEX)
  const wordAt = new THREE.BufferAttribute(new Float32Array(LETTERS * 2), 2)
  letters.geometry.setAttribute('aWord', wordAt)

  /** Draws words on a hidden canvas and gives each spark one lit pixel to sit on. */
  function trace(el: HTMLElement): boolean {
    const words = findWords(el)
    const page = document.createElement('canvas')
    page.width = innerWidth
    page.height = innerHeight
    const ctx = page.getContext('2d', { willReadFrequently: true })!
    ctx.textBaseline = 'middle'
    for (const w of words) {
      ctx.font = w.font
      ctx.setTransform(w.rect.width / ctx.measureText(w.text).width, 0, 0, 1, w.rect.left, w.rect.top + w.rect.height / 2)
      ctx.fillText(w.text, 0, 0)
    }
    const pixels = ctx.getImageData(0, 0, page.width, page.height).data
    const lit: number[] = []
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 110) lit.push((i - 3) / 4)
    if (!lit.length) return false
    for (let i = 0; i < LETTERS; i++) {
      const at = lit[Math.floor(Math.random() * lit.length)]
      wordAt.setXY(i, (((at % page.width) + Math.random()) / page.width) * 2 - 1, 1 - ((Math.floor(at / page.width) + Math.random()) / page.height) * 2)
    }
    wordAt.needsUpdate = true
    return true
  }

  let mood: Mood = 'idle'
  let speed = 1
  let nudge = 0
  let last = performance.now()
  let frame = 0
  let act: { kind: 'burst' | 'form'; age: number } | null = null
  const mouse = new THREE.Vector2(3, 3)

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false)
    u.uAspect.value = innerWidth / innerHeight
  }
  function move(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return
    mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
    if (u.uMouse.value.x > 2) u.uMouse.value.copy(mouse)
  }
  function draw(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    const look = LOOKS[mood]
    const ease = (from: number, to: number, rate: number) => (calm.matches ? to : from + (to - from) * (1 - Math.exp(-dt * rate)))
    u.uGather.value = ease(u.uGather.value, look.gather, look.gather ? 2.6 : 2)
    u.uFlare.value = ease(u.uFlare.value, look.flare + nudge, 5)
    u.uDim.value = ease(u.uDim.value, look.dim, 1.6)
    u.uSide.value = ease(u.uSide.value, look.side, 1.6)
    if (!calm.matches) u.uMouse.value.lerp(mouse, 1 - Math.exp(-dt * 7))
    speed = ease(speed, look.speed + nudge, 3)
    u.uFlow.value += dt * (calm.matches ? 0.05 : speed)
    nudge *= Math.exp(-dt * 2.6)
    if (act) {
      act.age += dt
      if (act.kind === 'burst') {
        u.uAway.value = Math.min(act.age / 1.5, 1)
        u.uShow.value = 1 - THREE.MathUtils.smoothstep(act.age, 1.5, 2.4)
      } else {
        u.uAway.value = 1 - Math.min(act.age / 1.25, 1)
        u.uShow.value = Math.min(act.age / 0.3, 1) * (1 - THREE.MathUtils.smoothstep(act.age, 1.3, 2))
      }
      if (act.age > 2.5) act = null
    }
    letters.visible = act !== null
    renderer.render(scene, camera)
    frame = requestAnimationFrame(draw)
  }
  const play = (kind: 'burst' | 'form', el: HTMLElement | null) => {
    if (!el || calm.matches || !trace(el)) return
    act = { kind, age: 0 }
    u.uAway.value = kind === 'burst' ? 0 : 1
    u.uShow.value = kind === 'burst' ? 1 : 0
  }

  resize()
  addEventListener('resize', resize)
  addEventListener('pointermove', move)
  frame = requestAnimationFrame(draw)

  return {
    set(next: Mood) { mood = next },
    /** Flares the flame a little, used for each keystroke. */
    stir() { if (!calm.matches) nudge = Math.min(nudge + 0.22, 1.2) },
    /** Breaks an element's words into sparks. Call it before the element leaves the page. */
    burst(el: HTMLElement | null) { play('burst', el) },
    /** Builds an element's words out of sparks. The CSS class "forged" fades in the real text on top. */
    form(el: HTMLElement | null) { play('form', el) },
    destroy() {
      cancelAnimationFrame(frame)
      removeEventListener('resize', resize)
      removeEventListener('pointermove', move)
      for (const p of [threads, letters]) {
        p.geometry.dispose()
        p.material.dispose()
      }
      renderer.dispose()
    },
  }
}
export type Sparks = ReturnType<typeof createSparks>
