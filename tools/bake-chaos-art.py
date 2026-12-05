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
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=int(os.environ.get("CHAOS_SAMPLES","384"));s.cycles.use_denoising=False
    s.cycles.max_bounces=6;s.cycles.diffuse_bounces=2;s.cycles.glossy_bounces=3;s.cycles.transmission_bounces=3;s.cycles.transparent_max_bounces=6
    s.cycles.caustics_reflective=False;s.cycles.caustics_refractive=False
    s.cycles.use_adaptive_sampling=True;s.cycles.adaptive_threshold=.012;s.cycles.sample_clamp_indirect=2
    s.render.resolution_x=w;s.render.resolution_y=h;s.render.resolution_percentage=100
    s.render.film_transparent=alpha;s.render.image_settings.file_format='PNG'
    s.world=bpy.data.worlds.new('Night studio');s.world.use_nodes=True
    s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.035,.065,.11,1)
    s.world.node_tree.nodes.get('Background').inputs[1].default_value=.3
    s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast'
    return s
def render(name):
    selected=os.environ.get('CHAOS_PASS')
    if selected and selected!=name and not (selected=='props' and (name.startswith('cannon') or name.startswith('target'))) and not (selected=='targets' and name.startswith('target')):return
    s=bpy.context.scene;s.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
def studio(center=(0,0,1)):
    light((-3,-4,7),650,(1,.81,.69),4,center);light((3,-1,4),500,(.54,.8,1),2.5,center)
    light((-2,3,5),900,(.58,.71,1),3,center);light((2,-3,.5),50,(1,.42,.4),2,center)

# Product materials share the terrace's warm key, cool sky and teal pool bounce.
def product_studio(center=(0,0,1)):
    light((-3.5,-4.5,5.7),420,(1,.89,.77),5.2,center)
    light((3,-2,4.2),170,(.67,.80,1),3.2,center)
    light((-1.7,3.0,3.5),520,(.57,.81,.78),3.6,center)
    light((0,-3,.25),25,(.68,.77,.75),2.8,center)
    # Tall strip reflections make silicone and latex read differently from metal.
    light((2.5,-3,2.5),95,(1,.92,.84),2.4,center)
    lamp=bpy.context.object;lamp.data.shape='RECTANGLE';lamp.data.size=.65;lamp.data.size_y=4

def lathe(name, profile, mat, bend=None, radial=96):
    verts=[];faces=[]
    for z,r in profile:
        bx=bend(z) if bend else 0
        for j in range(radial):
            a=j*math.tau/radial;verts.append((bx+r*math.cos(a),r*.92*math.sin(a),z))
    for i in range(len(profile)-1):
        for j in range(radial):
            a=i*radial+j;b=i*radial+(j+1)%radial;faces.append((a,b,b+radial,a+radial))
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    obj=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(obj);obj.data.materials.append(mat)
    for f in mesh.polygons:f.use_smooth=True
    sub=obj.modifiers.new('Continuous molded curvature','SUBSURF');sub.levels=2;sub.render_levels=2
    return obj

reset(768,1024)
silicone=material('Satin pearl mauve silicone',(.36,.205,.30),0,.33)
sp=silicone.node_tree.nodes.get('Principled BSDF').inputs
sp['Coat Weight'].default_value=.12;sp['Coat Roughness'].default_value=.3
sp['Subsurface Weight'].default_value=.075;sp['Subsurface Radius'].default_value=(.7,.32,.24);sp['IOR'].default_value=1.43
texture(silicone,185,.018)
# Roughness varies at manufacturing scale rather than introducing visible grain.
n=silicone.node_tree.nodes;l=silicone.node_tree.links
noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=12
ramp=n.new('ShaderNodeMapRange');ramp.inputs['To Min'].default_value=.27;ramp.inputs['To Max'].default_value=.36
l.new(noise.outputs['Fac'],ramp.inputs['Value']);l.new(ramp.outputs[0],sp['Roughness'])
dark=material('Fine graphite elastomer',(.018,.026,.030),.05,.46);texture(dark,140,.035)
metal=material('Satin bead blasted titanium',(.19,.24,.25),.88,.3);texture(metal,260,.022,(.12,1,7))
gold=material('Brushed champagne brass',(.53,.36,.18),.87,.26);texture(gold,240,.018,(.1,1,8))
pearl=material('Ivory ceramic insert',(.58,.61,.55),.18,.29)
led=material('Diffused warm mint indicators',(.25,.64,.48),.05,.3,1.5)
black=material('Inset black lacquer',(.008,.017,.021),.22,.25)
barrel=[]
bend=lambda z:.10*math.sin((z-.6)*1.15)-.035
profile=[(.58,.25),(.60,.36),(.66,.38),(.78,.34),(.94,.33),(1.12,.335),(1.40,.34),(1.70,.35),(2.02,.35),(2.27,.34),(2.42,.32),(2.48,.33)]
barrel.append(lathe('Single piece molded silicone shaft',profile,silicone,bend))
barrel.append(lathe('Soft contoured crown',[(2.39,.29),(2.43,.35),(2.48,.39),(2.55,.395),(2.69,.38),(2.83,.32),(2.93,.23),(2.985,.12),(3.005,.005)],silicone,bend))
barrel.append(torus('Fine crown molding edge',(bend(2.45),0,2.45),.353,.009,silicone))
# Restrained molded relief at the lower grip, continuous and soft.
for z in [1.02,1.15,1.28]:barrel.append(torus('Soft grip relief',(bend(z),0,z),.335,.010,silicone))
barrel.append(lathe('Flexible suction skirt',[(.56,.27),(.58,.43),(.605,.53),(.63,.55),(.67,.51),(.70,.40),(.73,.33)],silicone))
# Delicate parting line follows the side of the mold.
barrel.append(tube('Fine silicone parting line',[(bend(z)+r*.985,.035,z) for z,r in profile[3:-2]],silicone,.0025))
base=[]
base.append(cube('Machined chassis',(0,0,.35),(1.72,.93,.44),metal,.13))
base.append(cube('Floating ceramic top deck',(0,0,.565),(1.40,.79,.065),pearl,.065))
base.append(cube('Brass lower bumper',(0,-.49,.26),(1.48,.055,.075),gold,.03))
base.append(cube('Recessed front panel',(0,-.47,.43),(1.33,.03,.21),black,.045))
base.append(cube('Ceramic maker badge',(0,-.49,.44),(.48,.025,.17),pearl,.03))
label('CC',(0,-.51,.445),.11,metal);base.append(bpy.context.object)
for x in [-.57,.57]:
    base.append(sphere('Diffused indicator lens',(x,-.50,.44),(.066,.023,.025),led))
for x in [-.79,.79]:
    base.append(torus('Rubber wheel',(x,-.16,.20),.182,.056,dark,(math.pi/2,0,0)))
    base.append(sphere('Brushed wheel hub',(x,-.23,.20),(.145,.052,.145),metal))
    base.append(torus('Machined wheel ring',(x,-.276,.20),.116,.008,gold,(math.pi/2,0,0)))
    for a in range(8):
        aa=a*math.tau/8;base.append(sphere('Wheel fastener',(x+math.cos(aa)*.087,-.283,.20+math.sin(aa)*.087),(.008,.009,.008),gold))
for x in [-.70,.70]:
    for z in [.35,.51]:base.append(sphere('Flush chassis fastener',(x,-.479,z),(.015,.009,.015),gold))
for i in range(7):base.append(cube('Cooling vent',(.87,-.22+i*.065,.40),(.016,.027,.13),black,.012))
base.append(cube('Windup stem',(.97,.04,.47),(.35,.065,.065),gold,.02))
for z in [.35,.60]:base.append(torus('Playful brass windup key',(1.12,.04,z),.10,.027,gold,(math.pi/2,0,0)))
camera((.7,-10,3.7),(0,0,1.49),3.55);product_studio();render('cannon')
if os.environ.get('CHAOS_PASS') in (None,'props','cannon'):bpy.ops.wm.save_as_mainfile(filepath=str(out/'cannon.blend'))
for o in base:o.visible_camera=False
render('cannon-barrel')
for o in base:o.visible_camera=True
for o in barrel:o.visible_camera=False
render('cannon-base')

for idx,col in enumerate([(.43,.72,.57),(.84,.52,.40),(.61,.49,.72),(.50,.67,.78)]):
    reset(576,576)
    latex=material('Thin translucent tinted latex',col,0,.29,transmission=.12)
    pp=latex.node_tree.nodes.get('Principled BSDF').inputs
    pp['IOR'].default_value=1.46;pp['Coat Weight'].default_value=.16;pp['Coat Roughness'].default_value=.23
    pp['Subsurface Weight'].default_value=0;texture(latex,110,.012)
    # A restrained transparent component keeps the playfield visible through the film.
    nt=latex.node_tree;bs=nt.nodes.get('Principled BSDF');output=nt.nodes.get('Material Output')
    clear=nt.nodes.new('ShaderNodeBsdfTransparent');mix=nt.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.28
    nt.links.new(bs.outputs[0],mix.inputs[1]);nt.links.new(clear.outputs[0],mix.inputs[2]);nt.links.new(mix.outputs[0],output.inputs['Surface'])
    rim=material('Many layers of rolled latex',tuple(c*.82 for c in col),0,.34,transmission=.08)
    rim.node_tree.nodes.get('Principled BSDF').inputs['Coat Weight'].default_value=.08
    body=sphere('Thin inflated latex envelope',(0,0,0),(.88,.74,.90),latex)
    # Fine tension folds gather into the opening instead of covering the balloon in noise.
    for v in body.data.vertices:
        z=v.co.z;weight=max(0,(-z-.35)/.65)**2
        an=math.atan2(v.co.y,v.co.x);ripple=1+weight*(.022*math.sin(an*13)+.009*math.sin(an*21))
        v.co.x*=ripple;v.co.y*=ripple
    # Thin-film approximation: transmitted background and surface reflection, without treating the air-filled center as solid glass.
    lathe('Tapered reservoir',[(.83,.105),(.91,.095),(1.02,.075),(1.10,.065),(1.15,.04),(1.16,.003)],latex,lambda z:.03+max(0,z-.9)*.2)
    # Rolled opening and inner lip remain part of one recognizable material.
    torus('Rolled opening lip',(0,-.018,-.78),.35,.052,rim,(math.radians(23),0,0))
    torus('Inner rolled fold',(0,-.024,-.78),.294,.015,latex,(math.radians(23),0,0))
    torus('Outer roll seam',(0,-.025,-.78),.382,.008,latex,(math.radians(23),0,0))
    for j in range(10):
        a=j*math.tau/10
        pts=[]
        for k in range(6):
            z=-.75+k*.035;r=.37+k*.055
            pts.append((math.cos(a)*r,math.sin(a)*r*.84,z))
        tube('Gathered film crease',pts,latex,.003)
    camera((.10,-7,1.5),(0,0,.09),2.55);product_studio((0,0,0));render('target-'+str(idx))
    if idx==0 and os.environ.get('CHAOS_PASS') in (None,'props','target-0'):bpy.ops.wm.save_as_mainfile(filepath=str(out/'latex.blend'))

reset(840,1820,False)
stone=material('Honed midnight terrace',(.065,.09,.105),.03,.47);texture(stone,85,.045)
marble=material('Pale limestone coping',(.27,.31,.30),.02,.44);texture(marble,95,.035)
water=material('Deep teal water',(.018,.095,.11),.25,.18,transmission=.08);texture(water,8,.055,(1,5,.1))
stone.node_tree.nodes.get('Principled BSDF').inputs['Coat Weight'].default_value=.07
marble.node_tree.nodes.get('Principled BSDF').inputs['Coat Weight'].default_value=.10
water.node_tree.nodes.get('Principled BSDF').inputs['IOR'].default_value=1.333
building=material('Distant blue architecture',(.035,.065,.10),.25,.5)
window=material('Warm distant windows',(.7,.43,.24),.1,.4,1.3)
mint=material('Pool edge LEDs',(.12,.60,.52),.1,.2,3)
warm=material('Lantern warm light',(1,.53,.24),.1,.25,4)
cube('Terrace',(0,5,-.3),(80,80,.5),stone,.06)
cube('Pool water',(0,7,-.025),(8,11,.08),water,.12)
# Brushed pale coping, narrow inlays and ceramic waterline detail.
ceramic=material('Pool waterline ceramic',(.06,.19,.20),.12,.31)
for x in [-3.88,3.88]:
    cube('Recessed waterline tile',(x,7,.01),(.06,10.9,.045),ceramic,.012)
for y in [1.58,12.4]:cube('Waterline tile end',(0,y,.01),(7.8,.055,.045),ceramic,.012)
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
    bw=1.2+rng.random();cube('Skyline',(x,y,height/2),(bw,1.6,height),building,.06)
    if i%3==0:cube('Quiet rooftop light',(x,y-.82,height-.12),(bw*.88,.018,.025),window,.006)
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
sphere('Moon',(2,26,8),(.72,.15,.72),moon)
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
