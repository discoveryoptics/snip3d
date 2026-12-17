import { runStep } from './step'
const jobs = new Map()
self.onmessage = async ({ data }) => {
  if (data.key != null) {
    const job = jobs.get(data.key)
    jobs.delete(data.key)
    if (data.error) job.reject(Error(data.error))
    else job.resolve(data.triangles)
    return
  }
  try {
    await runStep(
      new Uint8Array(data.source),
      (bytes, key, expected) =>
        new Promise((resolve, reject) => {
          jobs.set(key, { resolve, reject })
          // Keep the original for fallback if an unpartitioned import fails.
          postMessage({ source: bytes.buffer, key, expected }, expected ? [bytes.buffer] : [])
        }),
      (stats) => postMessage({ stats }),
      { parallel: data.parallel, progressive: data.progressive },
    )
    postMessage({ finished: true })
  } catch (error) {
    postMessage({ error: error.message })
  }
}
