import * as THREE from 'three'
import { bodyOf } from './avatars'

// Pictures of the characters in the colors people wear, each made once.
const made = new Map<string, Promise<string>>()
let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | undefined

function open() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(192, 192, false)
  const scene = new THREE.Scene()
  const light = new THREE.DirectionalLight(0xfff2d8, 2)
  light.position.set(-2, 3, 4)
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb09a72, 2.4), light)
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 20)
  camera.position.set(0.5, 1.5, 4)
  camera.lookAt(0, 1.22, 0)
  return { renderer, scene, camera }
}

export function portrait(avatar: string, color: string): Promise<string> {
  const key = `${avatar}/${color}`
  let picture = made.get(key)
  if (!picture) {
    picture = bodyOf(avatar, color).then(({ body, clips }) => {
      const idle = THREE.AnimationClip.findByName(clips, 'Idle')
      if (idle) {
        const mixer = new THREE.AnimationMixer(body)
        mixer.clipAction(idle).play()
        mixer.update(0)
      }
      const { renderer, scene, camera } = studio ??= open()
      scene.add(body)
      renderer.render(scene, camera)
      scene.remove(body)
      return renderer.domElement.toDataURL()
    })
    made.set(key, picture)
  }
  return picture
}
