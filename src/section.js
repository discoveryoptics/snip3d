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

// Draw the active plane in world coordinates. These shaders intentionally omit
// the model clipping chunks, so the rim extends beyond the clipped geometry.
export function createSectionGuide() {
  const tint = { value: new T.Color() }
  const glass = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { tint },
    vertexShader: `
      varying vec2 vUv;
      varying float grazing;
      void main(){
        vUv=uv;
        grazing=1.0-abs(normalize(normalMatrix*normal).z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      varying vec2 vUv;
      varying float grazing;
      void main(){
        vec2 edge=min(vUv,1.0-vUv)/max(fwidth(vUv),vec2(0.00001));
        float rim=exp(-min(edge.x,edge.y)*0.24);
        float band=abs(vUv.x+0.48*vUv.y-0.84);
        float glint=1.0-smoothstep(0.0,0.25,band);
        float reflection=0.12+0.18*vUv.y+0.25*glint+0.35*rim;
        gl_FragColor=vec4(mix(tint,vec3(1.),reflection),0.16+0.11*grazing+0.13*glint+0.37*rim);
        #include <colorspace_fragment>
      }`,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(1, 1), glass)
  plane.renderOrder = 100
  // A separate contour stays visible when viewed edge-on in an orthographic view.
  const outline = new T.LineLoop(
    new T.BufferGeometry().setFromPoints([
      new T.Vector3(-0.5, -0.5, 0),
      new T.Vector3(0.5, -0.5, 0),
      new T.Vector3(0.5, 0.5, 0),
      new T.Vector3(-0.5, 0.5, 0),
    ]),
    new T.ShaderMaterial({
      uniforms: { tint },
      transparent: true,
      depthWrite: false,
      vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 tint;
      void main(){
        gl_FragColor=vec4(tint,0.95);
        #include <colorspace_fragment>
      }`,
    }),
  )
  outline.renderOrder = 101
  plane.add(outline)
  plane.visible = false
  function update(bounds, planes, index) {
    plane.visible = index != null && !!planes[index]
    if (!plane.visible) return
    const axis = index % 3
    const slicing = planes[index]
    bounds.getCenter(plane.position)
    plane.position.setComponent(axis, -slicing.constant * slicing.normal.getComponent(axis))
    plane.rotation.set(axis === 1 ? -Math.PI / 2 : 0, axis === 0 ? Math.PI / 2 : 0, 0)
    const size = bounds.getSize(new T.Vector3())
    const margin = Math.max(size.x, size.y, size.z) * 0.12
    plane.scale.set((axis === 0 ? size.z : size.x) + margin, (axis === 1 ? size.z : size.y) + margin, 1)
    tint.value.set(axisColors[axis])
  }
  return { plane, update }
}
