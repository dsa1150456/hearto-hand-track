import * as THREE from 'three'
import { createParticleSystem } from './particles.js'
import { initHandTracking } from './handTracking.js'

// ─── Three.js Scene ───
const canvas = document.getElementById('canvas3d')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setClearColor(0x050510)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  500
)
camera.position.set(0, 5, 45)

// Ambient light for subtle fills
scene.add(new THREE.AmbientLight(0x221133, 0.3))

// ─── Background stars ───
const starCount = 600
const starGeo = new THREE.BufferGeometry()
const starPos = new Float32Array(starCount * 3)
for (let i = 0; i < starCount; i++) {
  starPos[i * 3] = (Math.random() - 0.5) * 300
  starPos[i * 3 + 1] = (Math.random() - 0.5) * 300
  starPos[i * 3 + 2] = -40 - Math.random() * 120
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
scene.add(
  new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.15,
      transparent: true,
      opacity: 0.4
    })
  )
)

// ─── Particle system ───
const ps = createParticleSystem()
scene.add(ps.points)

// ─── State ───
let heartDetected = false
let heartbeatActive = false
let heartProgress = 0 // 0 → scattered, 1 → heart formed
let heartbeatIntensity = 0 // 0 → still, 1 → full heartbeat
let targetRotationY = 0 // parallax rotation target
let currentRotationY = 0
let prevHandX = null // track hand x for movement-based rotation
let time = 0
const clock = new THREE.Clock()

// ─── Status UI ───
const statusEl = document.getElementById('status')

function updateStatus(text, isHeart) {
  statusEl.textContent = text
  statusEl.classList.toggle('heart-active', isHeart)
}

// ─── Hand tracking integration ───
const video = document.getElementById('video')
const overlay = document.getElementById('overlay')

initHandTracking({
  video,
  overlayCanvas: overlay,
  onResults(results, gestureState) {
    heartDetected = gestureState.ily
    heartbeatActive = gestureState.pinch

    // Track hand x position for movement-based rotation
    if (gestureState.handX !== null) {
      if (prevHandX !== null) {
        const dx = gestureState.handX - prevHandX
        targetRotationY += dx * -3.0 // map hand movement to rotation
      }
      prevHandX = gestureState.handX
    } else {
      prevHandX = null
    }

    if (heartDetected && heartbeatActive) {
      updateStatus('🤟 ILY + 💓 Heartbeat!', true)
    } else if (heartDetected) {
      updateStatus('🤟 ILY detected — heart forming!', true)
    } else if (heartbeatActive && heartProgress > 0.3) {
      updateStatus('💓 Heart is beating!', false)
    } else if (results.multiHandLandmarks?.length > 0) {
      updateStatus('Left: ILY 🤟 · Right: pinch 🤏 for heartbeat', false)
    } else {
      updateStatus('Show your hands to the camera', false)
    }
  }
})
  .then(() => updateStatus('Left: ILY 🤟 to form heart · Right: pinch 🤏 for heartbeat', false))
  .catch((err) => {
    console.error(err)
    updateStatus('Camera access required. Please allow camera permissions.', false)
  })

// ─── Animation loop ───
function animate() {
  requestAnimationFrame(animate)

  const delta = clock.getDelta()
  time += delta

  ps.material.uniforms.uTime.value = time

  // Smooth heart progress transition
  const target = heartDetected ? 1 : 0
  const speed = heartDetected ? 0.025 : 0.015
  heartProgress += (target - heartProgress) * speed
  heartProgress = Math.max(0, Math.min(1, heartProgress))
  ps.material.uniforms.uHeartProgress.value = heartProgress

  // Smooth heartbeat intensity (only active when heart is mostly formed)
  const beatTarget = (heartbeatActive && heartProgress > 0.3) ? 1 : 0
  heartbeatIntensity += (beatTarget - heartbeatIntensity) * 0.06
  heartbeatIntensity = Math.max(0, Math.min(1, heartbeatIntensity))
  ps.material.uniforms.uHeartbeat.value = heartbeatIntensity

  // Interpolate particle positions
  const pos = ps.geometry.attributes.position.array
  for (let i = 0; i < ps.PARTICLE_COUNT; i++) {
    const i3 = i * 3

    // Lerp between scattered and heart positions
    const lerpSpeed = 0.02 + heartProgress * 0.03
    const tx = ps.heartPositions[i3] * heartProgress + ps.scatteredPositions[i3] * (1 - heartProgress)
    const ty = ps.heartPositions[i3 + 1] * heartProgress + ps.scatteredPositions[i3 + 1] * (1 - heartProgress)
    const tz = ps.heartPositions[i3 + 2] * heartProgress + ps.scatteredPositions[i3 + 2] * (1 - heartProgress)

    pos[i3] += (tx - pos[i3]) * lerpSpeed
    pos[i3 + 1] += (ty - pos[i3 + 1]) * lerpSpeed
    pos[i3 + 2] += (tz - pos[i3 + 2]) * lerpSpeed
  }
  ps.geometry.attributes.position.needsUpdate = true

  // Update colors: vivid pink/magenta, brighter on heartbeat
  const col = ps.geometry.attributes.color.array
  for (let i = 0; i < ps.PARTICLE_COUNT; i++) {
    const i3 = i * 3
    const hue = (0.92 + (i / ps.PARTICLE_COUNT) * 0.1) % 1
    const sat = 0.6 + heartProgress * 0.3 + heartbeatIntensity * 0.1
    const light = 0.45 + heartProgress * 0.3 + heartbeatIntensity * 0.1
    const c = new THREE.Color().setHSL(hue, sat, light)
    col[i3] = c.r
    col[i3 + 1] = c.g
    col[i3 + 2] = c.b
  }
  ps.geometry.attributes.color.needsUpdate = true

  // Smooth damp toward target (only moves when hand moved)
  currentRotationY += (targetRotationY - currentRotationY) * 0.05
  ps.points.rotation.y = currentRotationY
  // Slight tilt for 3D depth feel
  ps.points.rotation.x = Math.sin(currentRotationY * 0.5) * 0.08

  renderer.render(scene, camera)
}

// ─── Resize ───
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  ps.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2)
})

animate()
