import bpy as b,bmesh,math,json,os
from mathutils import Vector
for name in ['planet','motor','bearing']:
 b.ops.wm.read_factory_settings(use_empty=True)
 s=b.context.scene
 s.render.engine='CYCLES'
 s.cycles.samples=18
 s.cycles.use_denoising=True
 s.render.film_transparent=True
 s.render.resolution_x=960
 s.render.resolution_y=840
 s.render.resolution_percentage=100
 s.world=b.data.worlds.new('studio')
 s.world.use_nodes=True
 tree=s.world.node_tree
 tex=tree.nodes.new('ShaderNodeTexEnvironment')
 tex.image=b.data.images.load(b.utils.resource_path('LOCAL')+'/datafiles/studiolights/world/studio.exr')
 tree.links.new(tex.outputs[0],tree.nodes['Background'].inputs[0])
 tree.nodes['Background'].inputs[1].default_value=.7
 s.view_settings.view_transform='AgX'
 s.view_settings.look='AgX - Medium High Contrast'
 for item in json.load(open('/tmp/'+name+'.json')):
  p,t,c=item.values()
  me=b.data.meshes.new('part')
  me.from_pydata(list(zip(*[iter(p)]*3)),[],list(zip(*[iter(t)]*3)))
  obj=b.data.objects.new('mesh',me)
  s.collection.objects.link(obj)
  bm=bmesh.new()
  bm.from_mesh(me)
  bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.001)
  for f in bm.faces:f.smooth=True
  for e in bm.edges:e.smooth=e.calc_face_angle(0)<.4
  bm.to_mesh(me)
  bm.free()
  bev=obj.modifiers.new('bevel','BEVEL')
  bev.width=.33
  bev.segments=3
  bev.harden_normals=True
  bev.use_clamp_overlap=False
  m=b.data.materials.new('metal')
  m.use_nodes=True
  bs=m.node_tree.nodes.get('Principled BSDF')
  bs.inputs['Base Color'].default_value=[(int(c[i:i+2],16)/255)**2.2 for i in [1,3,5]]+[1]
  bs.inputs['Metallic'].default_value=.8
  bs.inputs['Roughness'].default_value=.28
  me.materials.append(m)
 target=Vector((0,0,{'planet':-10,'motor':-5,'bearing':0}[name]))
 def look(obj,pos):
  obj.location=Vector(pos)+target
  obj.rotation_euler=(-Vector(pos)).to_track_quat('-Z','Y').to_euler()
 b.ops.object.camera_add()
 cam=b.context.object
 s.camera=cam
 cam.data.type='ORTHO'
 cam.data.ortho_scale={'planet':132,'motor':161,'bearing':105}[name]
 look(cam,(230,-210,300 if name!='motor' else 180))
 cam.rotation_euler.rotate_axis('Z',.97)
 for pos,power,size in [((-80,80,120),250000,85),((70,-80,150),94000,70),((20,80,-80),180000,50),((-100,-100,-55),180000,70)]:
  b.ops.object.light_add(type='AREA')
  l=b.context.object
  look(l,pos)
  l.data.energy=power
  l.data.shape='RECTANGLE'
  l.data.size=size
  l.data.size_y=size*2
 s.render.filepath=os.path.abspath('public/'+name+'.png')
 b.ops.render.render(write_still=True)
