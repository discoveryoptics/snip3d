// Each job owns its WASM heap. Terminating the worker also frees OCCT's high-water allocation.
self.onmessage = async ({ data: { wasm, source, quality } }) => {
  try {
    const occt = await occtimportjs({ wasmBinary: wasm })
    postMessage({ progress: 45 })
    const [linearDeflection, angularDeflection] = [
      [0.004, 1],
      [0.001, 0.5],
      [0.0002, 0.2],
      [0.00005, 0.1],
    ][quality]
    const raw = occt.ReadStepFile(new Uint8Array(source), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection,
      angularDeflection,
    })
    if (!raw.success || !raw.meshes.length) throw Error('未找到可显示的 STEP 曲面，请检查文件。')
    postMessage({ progress: 88 })
    const meshes = raw.meshes.map((m) => ({
      name: m.name,
      color: m.color,
      faces: m.brep_faces?.length ? m.brep_faces : [{ first: 0, last: m.index.array.length / 3 - 1 }],
      p: new Float32Array(m.attributes.position.array),
      n: new Float32Array(m.attributes.normal?.array),
      t: new Uint32Array(m.index.array),
    }))
    for (const { p, n, t } of meshes) {
      if (!p.length || !t.length || p.length % 3 || t.length % 3)
        throw Error('几何内核返回空网格，无法完整显示此模型。')
      for (const v of p) if (!Number.isFinite(v)) throw Error('模型顶点无效')
      for (const v of n) if (!Number.isFinite(v)) throw Error('模型法线无效')
      for (const i of t) if (i >= p.length / 3) throw Error('模型索引越界')
    }
    postMessage(
      { root: raw.root, meshes },
      meshes.flatMap((m) => [m.p.buffer, m.n.buffer, m.t.buffer]),
    )
  } catch (e) {
    postMessage({
      error: /memory|bounds/i.test(e.message)
        ? '内存不足，请尝试较小的文件。'
        : e.message || 'STEP 解析失败',
    })
  }
}
