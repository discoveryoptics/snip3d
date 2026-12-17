const fs = require('fs')
require('../vendor/occt-import-js.js')().then((occt) => {
  for (let name of ['planet', 'motor', 'bearing']) {
    const meta = require('../public/' + name + '.json')
    const data = occt.ReadStepFile(fs.readFileSync('public/' + name + '.step'), {
      linearDeflection: 0.0005,
      angularDeflection: 0.16,
      linearDeflectionType: 'bounding_box_ratio',
    })
    if (meta.length !== data.meshes.length) throw Error('Sample structure mismatch: ' + name)
    const raw = data.meshes.map((m, i) => {
      const v = m.attributes.position.array
      return { p: v, t: m.index.array, c: meta[i].color }
    })
    fs.writeFileSync('/tmp/' + name + '.json', JSON.stringify(raw))
  }
})
