import * as THREE from 'three'

// ponytail: fewer particles on mobile for performance
const PARTICLE_COUNT = window.innerWidth < 600 ? 4000 : 8000

/**
 * Generate a densely-filled 3D heart volume.
 * Uses the 3D implicit heart equation for proper rounded lobes with depth:
 * (x² + 9/4·z² + y² - 1)³ - x²·y³ - 9/80·z²·y³ ≤ 0
 */
function generateHeartTargets(count) {
  const targets = new Float32Array(count * 3)
  const scale = 13

  let placed = 0
  while (placed < count) {
    // Sample in bounding box of the 3D heart
    const x = (Math.random() - 0.5) * 2.8   // -1.4..1.4
    const y = Math.random() * 2.8 - 1.4     // -1.4..1.4 (up axis, lobes)
    const z = (Math.random() - 0.5) * 2.0   // -1.0..1.0 (depth)

    const x2 = x * x
    const y2 = y * y
    const z2 = z * z
    const y3 = y2 * y
    const sum = x2 + 2.25 * z2 + y2 - 1
    const test = sum * sum * sum - x2 * y3 - (9 / 80) * z2 * y3

    if (test <= 0) {
      const i3 = placed * 3
      targets[i3] = x * scale
      targets[i3 + 1] = y * scale + 4
      targets[i3 + 2] = z * scale
      placed++
    }
  }
  return targets
}

/** Create a soft glow circle texture for particles */
function createParticleTexture() {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
  gradient.addColorStop(0.12, 'rgba(255, 180, 220, 0.95)')
  gradient.addColorStop(0.35, 'rgba(255, 80, 160, 0.6)')
  gradient.addColorStop(0.6, 'rgba(220, 40, 120, 0.25)')
  gradient.addColorStop(1, 'rgba(180, 20, 80, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)

  return new THREE.CanvasTexture(canvas)
}

export function createParticleSystem() {
  const geometry = new THREE.BufferGeometry()

  const positions = new Float32Array(PARTICLE_COUNT * 3)
  const colors = new Float32Array(PARTICLE_COUNT * 3)
  const sizes = new Float32Array(PARTICLE_COUNT)
  const seeds = new Float32Array(PARTICLE_COUNT) // per-particle random seed

  const scatteredPositions = new Float32Array(PARTICLE_COUNT * 3)
  const heartPositions = generateHeartTargets(PARTICLE_COUNT)

  // Initialize scattered positions (sphere cloud)
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const i3 = i * 3
    const theta = Math.random() * Math.PI * 2
    const phi = Math.acos(2 * Math.random() - 1)
    const r = 15 + Math.random() * 30

    scatteredPositions[i3] = r * Math.sin(phi) * Math.cos(theta)
    scatteredPositions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta)
    scatteredPositions[i3 + 2] = r * Math.cos(phi)

    positions[i3] = scatteredPositions[i3]
    positions[i3 + 1] = scatteredPositions[i3 + 1]
    positions[i3 + 2] = scatteredPositions[i3 + 2]

    // Vivid pink/magenta/hot-pink like reference image
    const hue = 0.9 + Math.random() * 0.12
    const color = new THREE.Color().setHSL(hue % 1, 0.7 + Math.random() * 0.3, 0.5 + Math.random() * 0.3)
    colors[i3] = color.r
    colors[i3 + 1] = color.g
    colors[i3 + 2] = color.b

    sizes[i] = 0.2 + Math.random() * 0.5
    seeds[i] = Math.random() * 100
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHeartProgress: { value: 0 },
      uHeartbeat: { value: 0 },
      uPointTexture: { value: createParticleTexture() },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) }
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aSeed;
      varying vec3 vColor;
      varying float vHeartProgress;
      varying float vHeartbeat;
      uniform float uTime;
      uniform float uHeartProgress;
      uniform float uHeartbeat;
      uniform float uPixelRatio;

      void main() {
        vColor = color;
        vHeartProgress = uHeartProgress;
        vHeartbeat = uHeartbeat;

        vec3 pos = position;

        // Gentle floating when scattered
        float floatMix = 1.0 - uHeartProgress;
        pos.x += sin(uTime * 0.4 + aSeed * 6.28) * 0.15 * floatMix;
        pos.y += cos(uTime * 0.3 + aSeed * 3.14) * 0.15 * floatMix;
        pos.z += sin(uTime * 0.5 + aSeed * 4.71) * 0.1 * floatMix;

        // Heartbeat effect: organic pump from center
        // Real heartbeat = two quick pumps then rest (lub-dub)
        if (uHeartbeat > 0.01) {
          float heartCenter_x = 0.0;
          float heartCenter_y = 4.0;
          float dx = pos.x - heartCenter_x;
          float dy = pos.y - heartCenter_y;
          float dz = pos.z;
          float dist = length(vec3(dx, dy, dz));

          // Lub-dub rhythm: two peaks per cycle
          float phase = fract(uTime * 1.2); // ~72 BPM
          float lub = smoothstep(0.0, 0.08, phase) * smoothstep(0.18, 0.08, phase);
          float dub = smoothstep(0.22, 0.30, phase) * smoothstep(0.42, 0.30, phase);
          float beat = (lub + dub * 0.7) * uHeartbeat;

          // Scale outward from center
          float expand = beat * 0.08;
          pos.x += dx * expand;
          pos.y += dy * expand;
          pos.z += dz * expand * 0.6;
        }

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        float sizeAttenuation = 280.0 / -mvPosition.z;
        float twinkle = 0.88 + 0.12 * sin(uTime * 2.0 + aSeed * 10.0);

        // Particles glow bigger on heartbeat
        float beatGlow = 1.0 + uHeartbeat * 0.25;
        gl_PointSize = aSize * sizeAttenuation * uPixelRatio * twinkle * (1.0 + uHeartProgress * 0.3) * beatGlow;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vHeartProgress;
      varying float vHeartbeat;
      uniform sampler2D uPointTexture;
      uniform float uTime;

      void main() {
        vec4 tex = texture2D(uPointTexture, gl_PointCoord);
        if (tex.a < 0.05) discard;

        // Vivid glow as heart forms
        vec3 finalColor = vColor * (1.0 + vHeartProgress * 0.5);

        // Warm bloom on heartbeat
        if (vHeartbeat > 0.01) {
          float phase = fract(uTime * 1.2);
          float lub = smoothstep(0.0, 0.08, phase) * smoothstep(0.18, 0.08, phase);
          float dub = smoothstep(0.22, 0.30, phase) * smoothstep(0.42, 0.30, phase);
          float beat = (lub + dub * 0.7) * vHeartbeat;
          finalColor += vec3(0.4, 0.1, 0.25) * beat;
        }

        float alpha = tex.a * (0.7 + vHeartProgress * 0.3);

        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })

  const points = new THREE.Points(geometry, material)

  return {
    points,
    geometry,
    material,
    positions,
    scatteredPositions,
    heartPositions,
    PARTICLE_COUNT
  }
}
