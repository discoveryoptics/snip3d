import * as T from 'three'

export const axisColors = ['#ff9393', '#66efbb', '#75bdff']

export function sectionPlanes(bounds, clip) {
  if (!clip) return []
  return clip.map((percent, index) => {
    const axis = index % 3
    const sign = index < 3 ? 1 : -1
    const position = T.MathUtils.lerp(
      bounds.min.getComponent(axis),
      bounds.max.getComponent(axis),
      percent / 100,
    )
    return new T.Plane(new T.Vector3().setComponent(axis, sign), -sign * position)
  })
}

// Keep the guide out of the model's clipping shader. Its only boundaries
// are the view frustum and the depth of geometry in front of the cut.
export function createSectionGuide() {
  const opacity = 0.3
  const tint = { value: new T.Color() }
  const glass = new T.ShaderMaterial({
    opacity,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { tint, opacity: { value: opacity } },
    vertexShader: `
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float opacity;
      void main(){
        gl_FragColor=vec4(tint,opacity);
        #include <colorspace_fragment>
      }`,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(1, 1), glass)
  plane.renderOrder = 100
  plane.visible = false
  // Seen exactly edge-on, a mathematical plane projects to a single line.
  const edge = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(-0.5, 0, 0), new T.Vector3(0.5, 0, 0)]),
    glass.clone(),
  )
  edge.material.uniforms = glass.uniforms
  edge.renderOrder = 100
  edge.visible = false
  plane.add(edge)
  const corner = new T.Vector3(),
    forward = new T.Vector3(),
    normal = new T.Vector3()
  const inverse = new T.Quaternion()
  let axis, position
  function update(bounds, planes, index) {
    plane.visible = index != null && !!planes[index]
    if (!plane.visible) return
    axis = index % 3
    const slicing = planes[index]
    normal.copy(slicing.normal)
    position = -slicing.constant * normal.getComponent(axis)
    bounds.getCenter(plane.position)
    plane.position.setComponent(axis, position)
    plane.rotation.set(axis === 1 ? -Math.PI / 2 : 0, axis === 0 ? Math.PI / 2 : 0, 0)
    tint.value.set(axisColors[axis])
  }
  function fit(camera) {
    if (!plane.visible) return
    // Enclose the entire frustum, including asymmetric camera offsets, so
    // even at a grazing angle the finite mesh has no visible outer edges.
    const mid = (camera.near + camera.far) / 2
    camera.getWorldDirection(forward)
    plane.position.copy(camera.position).addScaledVector(forward, mid).setComponent(axis, position)
    let radius = 0
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        corner.set(x, y, 1).applyMatrix4(camera.projectionMatrixInverse)
        corner.z += mid
        radius = Math.max(radius, corner.length())
      }
    plane.scale.setScalar(2.01 * radius)
    edge.visible = !!camera.isOrthographicCamera && Math.abs(forward.dot(normal)) < 1e-7
    glass.visible = !edge.visible
    if (edge.visible) {
      corner.crossVectors(forward, normal).applyQuaternion(inverse.copy(plane.quaternion).invert())
      edge.rotation.z = Math.atan2(corner.y, corner.x)
    }
  }
  return { plane, update, fit }
}
