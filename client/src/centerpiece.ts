import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** What an office puts over its fountain. `models` are paths on its server, from bottom to top. */
export type CenterpieceConfig = { models: string[]; hologram: boolean }

const TALL = 3.8 // each of them
const GAP = 0.7
const FIRST = 3.4 // from the ground to the lowest one
const BEAM = 2.35 // the light comes out of the top of the fountain
const TURN = 0.45 // radians per second
const LIGHT = 0x5fd4ff

/** Light in the color of the model: brighter at its edges, with lines that move through it. */
function hologram(color: THREE.Color, time: { value: number }) {
  // Dark colors would be holes in the light.
  const shine = color.clone()
  const { h, s, l } = shine.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace)
  shine.setHSL(l > 0.9 ? 0.52 : h, l > 0.9 ? 1 : Math.max(s, 0.75), Math.min(0.58, Math.max(l, 0.5)), THREE.SRGBColorSpace)
  return new THREE.ShaderMaterial({
    transparent: true, side: THREE.FrontSide, uniforms: { shine: { value: shine }, time },
    vertexShader: `
      varying vec3 at; varying vec3 facing; varying vec3 eye;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        at = world.xyz;
        facing = normalize(mat3(modelMatrix) * normal);
        eye = normalize(cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 shine; uniform float time;
      varying vec3 at; varying vec3 facing; varying vec3 eye;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(facing), normalize(eye))), 2.2);
        float lines = 0.5 + 0.5 * sin(at.y * 42.0 - time * 5.0);
        float sweep = smoothstep(0.94, 1.0, sin(at.y * 0.9 - time * 1.4));
        float side = 0.82 + 0.18 * normalize(facing).y; // so that its sides differ
        vec3 color = mix(shine * side, vec3(1.0), clamp(edge * 0.5 + sweep * 0.55 + lines * 0.12, 0.0, 1.0));
        gl_FragColor = vec4(color, clamp(0.8 + 0.1 * lines + edge * 0.2, 0.0, 0.97));
        #include <colorspace_fragment>
      }`,
  })
}

/** The models of an office, floating over the middle of the map and turning slowly. */
export class Centerpiece {
  readonly group = new THREE.Group()
  private readonly time = { value: 0 }
  private readonly turning: THREE.Object3D[] = []
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches
  private ended = false

  constructor(server: string, { models, hologram: light }: CenterpieceConfig) {
    void this.load(server, models, light).catch((error) => console.warn('The centerpiece of this office does not work:', error))
  }

  private async load(server: string, models: string[], light: boolean) {
    // A model brings everything with it. It must not make us ask anybody else for something.
    const manager = new THREE.LoadingManager()
    manager.setURLModifier((url) => (/^(blob|data):/.test(url) ? url : 'data:,'))
    const loader = new GLTFLoader(manager)
    const loaded = await Promise.all(models.map(async (path) => {
      const response = await fetch(server + path)
      if (!response.ok) throw new Error(`${path}: ${response.status}`)
      return (await loader.parseAsync(await response.arrayBuffer(), '')).scene
    }))
    if (this.ended) return
    loaded.forEach((model, i) => {
      const box = new THREE.Box3().setFromObject(model)
      const size = box.getSize(new THREE.Vector3())
      const turning = new THREE.Group()
      model.position.sub(box.getCenter(new THREE.Vector3()))
      turning.add(model)
      turning.scale.setScalar(TALL / Math.max(size.x, size.y, size.z, 0.001))
      turning.position.y = FIRST + TALL / 2 + i * (TALL + GAP)
      model.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return
        part.castShadow = !light
        if (!light) return
        const was = Array.isArray(part.material) ? part.material[0] : part.material
        part.material = hologram(was.color ?? new THREE.Color(LIGHT), this.time)
        was.dispose()
      })
      this.turning.push(turning)
      this.group.add(turning)
    })
    if (light && loaded.length) {
      const high = FIRST + loaded.length * (TALL + GAP)
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(TALL * 0.62, 0.35, high - BEAM, 40, 1, true).translate(0, (high + BEAM) / 2, 0),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { shine: { value: new THREE.Color(LIGHT) } },
          vertexShader: 'varying float up; void main() { up = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform vec3 shine; varying float up; void main() { gl_FragColor = vec4(shine, 0.3 * pow(1.0 - up, 1.5)); \n#include <colorspace_fragment>\n }',
        }),
      )
      beam.renderOrder = 1
      this.group.add(beam)
    }
  }

  frame(delta: number) {
    if (this.still) return
    this.time.value += delta
    // Neighbours turn against each other.
    this.turning.forEach((one, i) => { one.rotation.y += delta * TURN * (i % 2 ? -1 : 1) })
    this.group.position.y = Math.sin(this.time.value * 0.9) * 0.12
  }

  end() {
    this.ended = true
    this.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      part.geometry.dispose()
      for (const material of [part.material].flat()) material.dispose()
    })
    this.group.removeFromParent()
  }
}
