"""Optional: rebuild the bundled example CAD parts with Gmsh."""
import gmsh as g, math as m,json
g.initialize()
g.option.setNumber('General.Terminal',0)
o=g.model.occ
def begin(name):
 global meta
 g.model.add(name)
 meta=[]
def save(name):
 o.synchronize()
 g.write('public/'+name+'.step')
 json.dump(meta,open('public/'+name+'.json','w'),ensure_ascii=False)
def ring(r,z,h,b=0,x=0,y=0):
 t=o.addCylinder(x,y,z,0,0,h,r)
 return cut(t,[ring(b,z-1,h+2,0,x,y)]) if b else t
def cut(t,tools):
 return o.cut([(3,t)],[(3,c) for c in tools])[0][0][1]
def polar(n,r,a=0):
 return [(r*m.cos(i*m.tau/n+a),r*m.sin(i*m.tau/n+a)) for i in range(n)]
def prism(points,z,h):
 pts=[o.addPoint(x,y,z) for x,y in points]
 wire=o.addCurveLoop([o.addLine(i,j) for i,j in zip(pts,pts[1:]+pts[:1])])
 return o.extrude([(2,o.addPlaneSurface([wire]))],0,0,h)[1][1]
def gear(n,r,z,h,b,x=0,y=0):
 p=[]
 for i in range(n):
  for d,v in [(-.5,-1.6),(-.32,-1.6),(-.17,1.45),(.17,1.45),(.32,-1.6)]:
   a=m.tau*(i+d)/n
   p.append((x+(r+v)*m.cos(a),y+(r+v)*m.sin(a)))
 return cut(prism(p,z,h),[ring(b,z-1,h+2,0,x,y)])
def part(tag,name,color,group):
 meta.append(dict(tag=tag,name=name,color=color,group=group))
def bolts(n,r,z):
 for i,(x,y) in enumerate(polar(n,r)):
  t=ring(2.5,z,2.7,0,x,y)
  part(cut(t,[prism([(x+u,y+v) for u,v in polar(6,1.45)],z+1,3)]),'内六角螺钉 '+str(i+1),black,'紧固件')
def holes(t,n,r,b,z,h):
 return cut(t,[ring(b,z-1,h+2,0,x,y) for x,y in polar(n,r)])
steel='#b6c4cf'
black='#343d49'
green='#39bb94'
dark='#536070'
begin('planet')
part(holes(ring(48,-25,7,13),12,43,2,-25,7),'固定法兰',steel,'壳体')
part(ring(39,-36,11,13),'后盖',dark,'壳体')
part(ring(31,-40,4,8),'输入端盖',steel,'壳体')
part(ring(41,-18,20,36),'减速箱体',green,'壳体')
for i in range(4): part(ring(42,-16+i*4,2,41),'散热环 '+str(i+1),green,'壳体')
part(ring(44,2,5,36),'连接环',black,'壳体')
part(ring(46,7,6,36),'前盖法兰',steel,'壳体')
part(ring(36,-3,16,34.5),'内齿圈',dark,'传动组件')
part(ring(33,-3,3,8),'行星架',black,'传动组件')
part(ring(24,-17,14,9),'输入轴承',steel,'传动组件')
part(ring(8,-43,70,3.5),'中心轴',steel,'传动组件')
part(gear(16,12,0,14,8),'太阳轮',green,'传动组件')
for i,(x,y) in enumerate(polar(3,23,m.pi/2)):
 part(gear(15,11,0,14,5,x,y),'行星齿轮 '+str(i+1),steel,'传动组件')
 part(ring(5,0,15,2.6,x,y),'滚针轴承 '+str(i+1),dark,'传动组件')
 part(ring(2.6,0,16,1,x,y),'定位销 '+str(i+1),steel,'传动组件')
part(ring(10,14,3,8),'轴套',black,'传动组件')
part(ring(9,17,2,8),'锁紧环',steel,'传动组件')
bolts(12,41,13)
save('planet')
begin('bearing')
part(ring(42,-10,20,34),'外圈',steel,'轴承套圈')
part(ring(25,-10,20,18),'内圈',steel,'轴承套圈')
for i,(x,y) in enumerate(polar(14,29.5)):
 part(g.model.occ.addSphere(x,y,0,4.5),'滚珠 '+str(i+1),dark,'滚动体')
for i in [-1,1]:
 part(holes(ring(33.9,4*i-0.5,1,25.1),14,29.5,3.0,4*i-0.5,1),'保持架',green,'轴承套圈')
save('bearing')
begin('motor')
part(ring(33,-48,60,10),'电机外壳',dark,'定子')
for i in range(11): part(ring(36,-44+i*5,2,33),'散热片 '+str(i+1),black,'定子')
part(ring(34,-53,5),'后端盖',green,'定子')
part(ring(27,-57,4),'保护盖',steel,'定子')
part(ring(35,12,4,10),'密封圈',green,'定子')
part(cut(o.addBox(-35,-35,16,70,70,6),[ring(3.5,15,8,0,x,y) for x,y in polar(4,40,m.pi/4)]+[ring(10,15,8)]),'安装法兰',steel,'定子')
part(ring(23,22,3,10),'止口',steel,'定子')
part(ring(13,25,3,8),'轴承',black,'转子')
part(ring(8,-46,102,3),'输出轴',steel,'转子')
part(o.addBox(-2,7.8,33,4,1.8,18),'平键',dark,'转子')
bolts(4,29,22)
save('motor')
g.finalize()
