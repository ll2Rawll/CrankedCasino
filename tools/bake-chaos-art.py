"""Original Chaos Cum models and moonlit terrace. Blender -b -P tools/bake-chaos-art.py.
Use CHAOS_BAKE_DIR for intermediates; pack with tools/pack-chaos-art.py.
"""
import bpy, math, os, random, tempfile
from pathlib import Path
from mathutils import Vector
out=Path(os.environ.get('CHAOS_BAKE_DIR', str(Path(tempfile.gettempdir())/'chaos-bakes')))
out.mkdir(parents=True,exist_ok=True)

def material(name, color, metal=0, rough=.3, emission=0, transmission=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF').inputs
    p['Base Color'].default_value=(*color,1);p['Metallic'].default_value=metal;p['Roughness'].default_value=rough
    p['Coat Weight'].default_value=.45;p['Coat Roughness'].default_value=.16
    p['Transmission Weight'].default_value=transmission
    p['Emission Color'].default_value=(*color,1);p['Emission Strength'].default_value=emission
    return m

def texture(m,scale=160,amount=.045,stretch=(1,1,1)):
    n=m.node_tree.nodes;l=m.node_tree.links;p=n.get('Principled BSDF')
    coord=n.new('ShaderNodeTexCoord');mapping=n.new('ShaderNodeVectorMath');mapping.operation='MULTIPLY';mapping.inputs[1].default_value=stretch
    l.new(coord.outputs['Generated'],mapping.inputs[0])
    noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=scale;noise.inputs['Detail'].default_value=3
    l.new(mapping.outputs[0],noise.inputs['Vector'])
    bump=n.new('ShaderNodeBump');bump.inputs['Strength'].default_value=amount;bump.inputs['Distance'].default_value=.035
    l.new(noise.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs[0],p.inputs['Normal'])

def sphere(name,loc,scale,mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,location=loc)
    o=bpy.context.object;o.name=name;o.scale=scale;o.data.materials.append(mat)
    for f in o.data.polygons:f.use_smooth=True
    return o

def cube(name,loc,size,mat,bevel=.07):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        b=o.modifiers.new('Soft manufactured edges','BEVEL');b.width=bevel;b.segments=5
        o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    o.data.materials.append(mat);return o

def tube(name,points,mat,r=.035):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=4
    s=c.splines.new('BEZIER');s.bezier_points.add(len(points)-1)
    for b,co in zip(s.bezier_points,points):b.co=co;b.handle_left_type='AUTO';b.handle_right_type='AUTO'
    o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);c.materials.append(mat);return o

def torus(name,loc,major,minor,mat,rot=(0,0,0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major,minor_radius=minor,major_segments=64,minor_segments=12,location=loc,rotation=rot)
    o=bpy.context.object;o.name=name;o.data.materials.append(mat)
    for f in o.data.polygons:f.use_smooth=True
    return o

def label(txt,loc,size,mat):
    bpy.ops.object.text_add(location=loc,rotation=(math.pi/2,0,0));o=bpy.context.object
    o.data.body=txt;o.data.size=size;o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.extrude=.002;o.data.materials.append(mat)

def aim(o,pt):o.rotation_euler=(Vector(pt)-o.location).to_track_quat('-Z','Y').to_euler()
def light(loc,energy,color,size=4,pt=(0,0,1)):
    bpy.ops.object.light_add(type='AREA',location=loc);o=bpy.context.object;o.data.energy=energy;o.data.color=color;o.data.shape='DISK';o.data.size=size;aim(o,pt)
def camera(loc,pt,scale):
    bpy.ops.object.camera_add(location=loc);o=bpy.context.object;aim(o,pt);o.data.type='ORTHO';o.data.ortho_scale=scale;bpy.context.scene.camera=o
def reset(w,h,alpha=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=256;s.cycles.use_denoising=False
    s.cycles.use_adaptive_sampling=True;s.cycles.adaptive_threshold=.025;s.cycles.sample_clamp_indirect=2
    s.render.resolution_x=w;s.render.resolution_y=h;s.render.resolution_percentage=100
    s.render.film_transparent=alpha;s.render.image_settings.file_format='PNG'
    s.world=bpy.data.worlds.new('Night studio');s.world.use_nodes=True
    s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.035,.065,.11,1)
    s.world.node_tree.nodes.get('Background').inputs[1].default_value=.3
    s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast'
    return s
def render(name):
    if os.environ.get('CHAOS_PASS') and os.environ['CHAOS_PASS']!=name:return
    s=bpy.context.scene;s.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
def studio(center=(0,0,1)):
    light((-3,-4,7),650,(1,.81,.69),4,center);light((3,-1,4),500,(.54,.8,1),2.5,center)
    light((-2,3,5),900,(.58,.71,1),3,center);light((2,-3,.5),50,(1,.42,.4),2,center)

reset(576,720)
silicone=material('Pearl lavender molded silicone',(.48,.23,.68),.04,.25);texture(silicone,120,.025)
dark=material('Graphite satin rubber',(.025,.037,.047),.12,.3);texture(dark,100,.09)
metal=material('Brushed titanium',(.21,.28,.31),.85,.27);texture(metal,200,.04,(.2,1,8))
gold=material('Champagne anodized trim',(.66,.39,.13),.8,.2)
pearl=material('Pearlescent faceplate',(.74,.77,.73),.5,.22)
led=material('Mint status lamps',(.1,.9,.7),.15,.2,3)
# A deliberately rounded, stylized novelty toy. No anatomical texturing.
body=tube('Comically curved silicone barrel',[(0,0,.64),(-.07,0,1.35),(.03,0,2.1),(.15,0,2.62)],silicone,.36)
sphere('Rounded toy cap',(.15,0,2.67),(.39,.36,.39),silicone)
torus('Soft cap seam',(.14,0,2.48),.35,.026,silicone)
for z in [1.05,1.21,1.37]:torus('Molded grip ripple',(-.065,0,z),.354,.019,silicone)
sphere('Suction foot',(0,0,.64),(.59,.48,.12),silicone)
cube('Machined chassis',(0,0,.35),(1.65,.86,.46),metal,.15)
cube('Gold bumper',(0,-.46,.29),(1.45,.08,.10),gold,.04)
cube('Front enamel plaque',(0,-.445,.46),(.69,.045,.26),pearl,.04)
label('CC',(0,-.478,.46),.16,dark)
for x in [-.67,.67]:
    torus('Rubber wheel',(x,-.19,.22),.205,.075,dark,(math.pi/2,0,0))
    sphere('Wheel hub',(x,-.29,.22),(.145,.055,.145),gold)
    for a in range(6):
        aa=a*math.tau/6;sphere('Hub bolt',(x+math.cos(aa)*.09,-.34,.22+math.sin(aa)*.09),(.013,.014,.013),metal)
for x in [-.53,.53]:sphere('Running lamp',(x,-.47,.48),(.055,.025,.035),led)
cube('Little windup stem',(.96,.04,.5),(.34,.07,.07),gold,.03)
for z in [.37,.64]:torus('Windup butterfly', (1.10,.04,z),.105,.035,gold,(math.pi/2,0,0))
camera((.65,-9,3.8),(0,0,1.5),3.6);studio();render('cannon')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'cannon.blend'))

for idx,col in enumerate([(.06,.62,.48),(.9,.31,.23),(.49,.23,.77),(.29,.59,.78)]):
    reset(448,448)
    latex=material('Translucent tinted latex',col,.08,.21,transmission=.22);texture(latex,18,.055,(1,1,.2))
    rim=material('Rolled latex rim',tuple(c*.77 for c in col),.07,.28,transmission=.12)
    sphere('Inflated balloon body',(0,0,0),(.94,.75,.94),latex)
    sphere('Small reservoir tip',(.04,0,1),(.14,.14,.23),latex)
    torus('Rolled opening',(0,0,-.83),.38,.09,rim)
    torus('Inner rolled edge',(0,0,-.85),.29,.035,latex)
    camera((.14,-7,2.1),(0,0,.08),2.6);studio((0,0,0));render('target-'+str(idx))

reset(840,1820,False)
stone=material('Honed midnight terrace',(.055,.10,.125),.15,.32);texture(stone,22,.13)
marble=material('Pale limestone coping',(.22,.29,.31),.12,.32);texture(marble,35,.12)
water=material('Deep teal water',(.018,.12,.14),.48,.15,transmission=.15);texture(water,11,.17,(1,5,.1))
building=material('Distant blue architecture',(.035,.065,.10),.25,.5)
window=material('Warm distant windows',(.7,.43,.24),.1,.4,1.3)
mint=material('Pool edge LEDs',(.12,.60,.52),.1,.2,3)
warm=material('Lantern warm light',(1,.53,.24),.1,.25,4)
cube('Terrace',(0,5,-.3),(80,80,.5),stone,.06)
cube('Pool water',(0,7,-.025),(8,11,.08),water,.12)
for x in [-4.2,4.2]:
    cube('Pool border',(x,7,.03),(.35,11.6,.16),marble,.06)
    cube('Luminous edge',(x*.96,7,.10),(.025,11.2,.025),mint,.012)
for y in [1.3,12.7]:cube('Pool end',(0,y,.035),(8.7,.35,.15),marble,.055)
# Fine floor joins provide believable scale and surface depth.
seam=material('Tile joints',(.019,.032,.04),.1,.55)
for x in range(-20,21,2):cube('Terrace joint',(x,-5,-.044),(.014,22,.008),seam,0)
for y in range(-14,16,2):cube('Terrace joint',(0,y,-.044),(36,.014,.008),seam,0)
rng=random.Random(23)
for i in range(24):
    x=-21+i*1.8;y=30+rng.random()*9;height=rng.uniform(1.5,4.5)
    cube('Skyline', (x,y,height/2),(1.2+rng.random(),1.6,height),building,.06)
    for zi in range(1,int(height/.4)):
        z=zi*.4
        for xx in [-.42,0,.42]:
            if rng.random()<.42:cube('Window',(x+xx,y-.82,z),(.09,.018,.17),window,.01)
moon=material('Moon pearl',(.69,.79,.87),0,.65,.8)
nodes=moon.node_tree.nodes;links=moon.node_tree.links;principled=nodes.get('Principled BSDF')
coord=nodes.new('ShaderNodeTexCoord');noise=nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=5;noise.inputs['Detail'].default_value=5;noise.inputs['Roughness'].default_value=.7
links.new(coord.outputs['Generated'],noise.inputs['Vector']);ramp=nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position=.32;ramp.color_ramp.elements[0].color=(.18,.23,.28,1)
ramp.color_ramp.elements[1].position=.7;ramp.color_ramp.elements[1].color=(.69,.76,.79,1)
links.new(noise.outputs['Fac'],ramp.inputs[0]);links.new(ramp.outputs[0],principled.inputs['Base Color']);links.new(ramp.outputs[0],principled.inputs['Emission Color'])
texture(moon,35,.18)
sphere('Moon',(2,26,8),(1.2,.18,1.2),moon)
leaf=material('Palm silhouettes',(.015,.05,.055),.05,.4)
trunk=material('Palm bark',(.11,.085,.065),.05,.65);texture(trunk,32,.3)
for x,y,height in [(-5.4,10,5.7),(5.6,14,6.4),(-6,19,7)]:
    tube('Bent palm trunk',[(x,y,0),(x+.18,y,height*.45),(x+.55,y,height)],trunk,.12)
    for a in range(9):
        an=a*math.tau/9;dx=math.cos(an);dy=math.sin(an)
        tube('Palm frond',[(x+.55,y,height),(x+.55+dx,y+dy,height+.25),(x+.55+2.1*dx,y+2.1*dy,height-.75)],leaf,.075)
        for k in range(3,9):
            d=k/5
            tube('Palm leaflets',[(x+.55+dx*d-dy*.35,y+dy*d+dx*.35,height-.13*d),
                (x+.55+dx*d,y+dy*d,height+.2-.2*d),
                (x+.55+dx*d+dy*.35,y+dy*d-dx*.35,height-.13*d)],leaf,.033)
for x in [-4.9,4.9]:
    for y in [1.3,7,12.8]:
        cube('Lantern pedestal',(x,y,.22),(.28,.28,.44),building,.04)
        cube('Lantern glass',(x,y,.51),(.20,.20,.22),warm,.05)
        bpy.ops.object.light_add(type='POINT',location=(x,y,.7));bpy.context.object.data.energy=18;bpy.context.object.data.color=(1,.54,.3)
for x in [-5.2,5.2]:
    cube('Lounger',(x,4,.34),(1.1,2.2,.16),marble,.12)
    back=cube('Lounger back',(x,4.8,.72),(1.1,.95,.16),marble,.10);back.rotation_euler.x=math.radians(35)
camera((0,-18,12),(0,8,3),25)
light((-5,-4,15),1400,(.46,.66,1),12,(0,5,0));light((4,9,8),700,(.55,.36,.8),7,(0,4,0))
light((0,7,1.2),160,(.14,.8,.72),7,(0,7,-.1))
render('terrace');bpy.ops.wm.save_as_mainfile(filepath=str(out/'terrace.blend'))
