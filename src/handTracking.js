/**
 * Hand tracking module using MediaPipe Hands.
 * - Left hand ILY (I Love You) sign → particles group into heart
 * - Right hand index-thumb pinch → heart shaker effect
 */

// MediaPipe Hands landmark indices
const THUMB_TIP = 4
const THUMB_IP = 3
const THUMB_MCP = 2
const INDEX_TIP = 8
const INDEX_DIP = 7
const INDEX_PIP = 6
const INDEX_MCP = 5
const MIDDLE_TIP = 12
const MIDDLE_DIP = 11
const MIDDLE_PIP = 10
const RING_TIP = 16
const RING_DIP = 15
const RING_PIP = 14
const PINKY_TIP = 20
const PINKY_DIP = 19
const PINKY_PIP = 18
const WRIST = 0
const PINKY_MCP = 17

function dist(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + ((a.z || 0) - (b.z || 0)) ** 2)
}

/** Check if a finger is extended (tip is further from wrist than PIP joint) */
function isFingerExtended(landmarks, tipIdx, pipIdx) {
  const wrist = landmarks[WRIST]
  const tip = landmarks[tipIdx]
  const pip = landmarks[pipIdx]
  return dist(tip, wrist) > dist(pip, wrist)
}

/** Check if a finger is curled (tip is closer to wrist than PIP joint) */
function isFingerCurled(landmarks, tipIdx, pipIdx) {
  const wrist = landmarks[WRIST]
  const tip = landmarks[tipIdx]
  const pip = landmarks[pipIdx]
  return dist(tip, wrist) < dist(pip, wrist) * 1.05
}

/**
 * Detect ILY (I Love You) sign on left hand.
 * ILY = Thumb extended + Index extended + Middle curled + Ring curled + Pinky extended
 */
export function detectILYSign(landmarks, handedness) {
  if (!landmarks) return false

  // Only accept left hand (MediaPipe reports mirrored, so "Right" label = user's left hand)
  if (handedness !== 'Right') return false

  const thumbExtended = isFingerExtended(landmarks, THUMB_TIP, THUMB_MCP)
  const indexExtended = isFingerExtended(landmarks, INDEX_TIP, INDEX_PIP)
  const middleCurled = isFingerCurled(landmarks, MIDDLE_TIP, MIDDLE_PIP)
  const ringCurled = isFingerCurled(landmarks, RING_TIP, RING_PIP)
  const pinkyExtended = isFingerExtended(landmarks, PINKY_TIP, PINKY_PIP)

  return thumbExtended && indexExtended && middleCurled && ringCurled && pinkyExtended
}

/**
 * Detect pinch gesture (index tip touching thumb tip) on right hand.
 * Returns true when index fingertip is close to thumb tip.
 */
export function detectPinch(landmarks, handedness) {
  if (!landmarks) return false

  // Only accept right hand (MediaPipe reports mirrored, so "Left" label = user's right hand)
  if (handedness !== 'Left') return false

  const thumbTip = landmarks[THUMB_TIP]
  const indexTip = landmarks[INDEX_TIP]
  const pinchDist = dist(thumbTip, indexTip)

  return pinchDist < 0.07
}

/**
 * Initialize MediaPipe hand tracking with the webcam.
 * Returns a cleanup function.
 */
export async function initHandTracking({ video, overlayCanvas, onResults }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, facingMode: 'user' }
  })
  video.srcObject = stream

  await new Promise((resolve) => {
    video.onloadedmetadata = () => {
      video.play()
      resolve()
    }
  })

  overlayCanvas.width = overlayCanvas.clientWidth
  overlayCanvas.height = overlayCanvas.clientHeight

  // Dynamic import for MediaPipe (works with Vite bundler)
  const handsModule = await import('@mediapipe/hands')
  const cameraModule = await import('@mediapipe/camera_utils')

  const hands = new handsModule.Hands({
    locateFile: (file) =>
      `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
  })

  hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.5
  })

  let gestureState = { ily: false, pinch: false, handX: null }

  hands.onResults((results) => {
    // Detect gestures per hand
    gestureState = { ily: false, pinch: false, handX: null }
    if (results.multiHandLandmarks && results.multiHandedness) {
      for (let i = 0; i < results.multiHandLandmarks.length; i++) {
        const lm = results.multiHandLandmarks[i]
        const label = results.multiHandedness[i]?.label || ''
        if (detectILYSign(lm, label)) {
          gestureState.ily = true
          gestureState.handX = lm[WRIST].x
        }
        if (detectPinch(lm, label)) gestureState.pinch = true
      }
    }
    drawHandOverlay(overlayCanvas, results, gestureState)
    onResults(results, gestureState)
  })

  const camera = new cameraModule.Camera(video, {
    onFrame: async () => {
      await hands.send({ image: video })
    },
    width: 640,
    height: 480
  })

  camera.start()

  return () => {
    camera.stop()
    hands.close()
    stream.getTracks().forEach((t) => t.stop())
  }
}

/** Draw hand landmarks on the overlay canvas */
function drawHandOverlay(canvas, results, gestureState) {
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)

  if (!results.multiHandLandmarks) return

  const connections = [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],
    [13,17],[17,18],[18,19],[19,20],[0,17]
  ]

  for (let h_i = 0; h_i < results.multiHandLandmarks.length; h_i++) {
    const landmarks = results.multiHandLandmarks[h_i]
    const handedness = results.multiHandedness?.[h_i]?.label || ''

    // Color based on gesture: ILY = pink, Pinch = gold, default = white
    let dotColor = 'rgba(255,255,255,0.8)'
    let lineColor = 'rgba(255,255,255,0.3)'

    if (handedness === 'Right' && gestureState.ily) {
      dotColor = '#ff69b4'
      lineColor = 'rgba(255,105,180,0.6)'
    } else if (handedness === 'Left' && gestureState.pinch) {
      dotColor = '#ff4080'
      lineColor = 'rgba(255,64,128,0.5)'
    }

    // Draw connections
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1.5
    for (const [a, b] of connections) {
      ctx.beginPath()
      ctx.moveTo(landmarks[a].x * w, landmarks[a].y * h)
      ctx.lineTo(landmarks[b].x * w, landmarks[b].y * h)
      ctx.stroke()
    }

    // Draw landmarks
    for (const lm of landmarks) {
      ctx.beginPath()
      ctx.arc(lm.x * w, lm.y * h, 2.5, 0, Math.PI * 2)
      ctx.fillStyle = dotColor
      ctx.fill()
    }
  }
}
