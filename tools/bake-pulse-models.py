"""Bake Pulse Cut's original 3D props. Run Blender -b -P this file, then run
python tools/pack-pulse-art.py with the same PULSE_BAKE_DIR environment variable.
Coordinates are a portrait model centered on the origin, with the front on -Y.
"""
import bpy, math, os, random, tempfile
from pathlib import Path
from mathutils import Vector

out = Path(os.environ.get('PULSE_BAKE_DIR', str(Path(tempfile.gettempdir()) / 'pulse-bakes')))
out.mkdir(parents=True, exist_ok=True)
finishes = [(0.98,.028,.27), (1,.17,.025), (.005,.68,.49), (.40,.055,.96),
            (.015,.67,1), (.9,.025,.40), (.025,.84,.38), (.94,.046,.075), (1,.52,.072)]
rng = random.Random(41)

def mat(name, color, metallic=0, rough=.32, glow=0, coat=.25):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF').inputs
    p['Base Color'].default_value=(*color,1)
    p['Metallic'].default_value=metallic; p['Roughness'].default_value=rough
    p['Coat Weight'].default_value=coat; p['Coat Roughness'].default_value=.14
    p['Emission Color'].default_value=(*color,1); p['Emission Strength'].default_value=glow
    return m

def surface(material, roughness, strength=.035):
    """Fine molded grain and directional machining under the clear coat."""
    nodes=material.node_tree.nodes; links=material.node_tree.links
    p=nodes.get('Principled BSDF')
    tex=nodes.new('ShaderNodeTexCoord')
    noise=nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=145
    noise.inputs['Detail'].default_value=2.5;noise.inputs['Roughness'].default_value=.62
    links.new(tex.outputs['Generated'],noise.inputs['Vector'])
    ramp=nodes.new('ShaderNodeMapRange')
    ramp.inputs['To Min'].default_value=roughness*.7
    ramp.inputs['To Max'].default_value=roughness*1.4
    links.new(noise.outputs['Fac'],ramp.inputs['Value']);links.new(ramp.outputs[0],p.inputs['Roughness'])
    bump=nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=strength
    bump.inputs['Distance'].default_value=.012
    links.new(noise.outputs['Fac'],bump.inputs['Height']);links.new(bump.outputs[0],p.inputs['Normal'])
    # Sparse hairline scuffs in the finish, subtle enough to preserve legible screens.
    wave=nodes.new('ShaderNodeTexWave');wave.bands_direction='Z'
    wave.inputs['Scale'].default_value=210;wave.inputs['Distortion'].default_value=8
    links.new(tex.outputs['Generated'],wave.inputs['Vector'])
    wear=nodes.new('ShaderNodeMath');wear.operation='MULTIPLY'
    links.new(wave.outputs['Fac'],wear.inputs[0]);wear.inputs[1].default_value=.08
    coat=nodes.new('ShaderNodeMath');coat.operation='ADD';coat.inputs[1].default_value=.10
    links.new(wear.outputs[0],coat.inputs[0]);links.new(coat.outputs[0],p.inputs['Coat Roughness'])

def rounded(name, location, size, bevel, material):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location)
    o=bpy.context.object; o.name=name; o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    b=o.modifiers.new('Molded corner','BEVEL'); b.width=bevel; b.segments=9
    b=o.modifiers.new('Panel normals','WEIGHTED_NORMAL'); b.keep_sharp=True
    o.data.materials.append(material)
    for f in o.data.polygons: f.use_smooth=True
    return o

def sphere(location,scale,material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,location=location)
    o=bpy.context.object; o.scale=scale; o.data.materials.append(material)
    for f in o.data.polygons:f.use_smooth=True
    return o

def line(points, material, width=.008):
    c=bpy.data.curves.new('Filament','CURVE'); c.dimensions='3D'; c.bevel_depth=width;c.bevel_resolution=3
    s=c.splines.new('POLY');s.points.add(len(points)-1)
    for p,co in zip(s.points,points):p.co=(*co,1)
    o=bpy.data.objects.new('Filament',c);bpy.context.collection.objects.link(o);c.materials.append(material);return o

def text_at(value,xyz,size,material,tilt=0):
    bpy.ops.object.text_add(location=xyz,rotation=(math.pi/2,0,tilt))
    o=bpy.context.object;o.data.body=value;o.data.size=size;o.data.align_x='CENTER';o.data.align_y='CENTER'
    o.data.space_character=1.03;o.data.materials.append(material)
    return o

def aim(o, target=(0,0,0)): o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()

def studio(yaw):
    bpy.ops.object.camera_add(location=(yaw,-7.4,2.45))
    cam=bpy.context.object; aim(cam,(0,0,.06)); cam.data.type='ORTHO';cam.data.ortho_scale=3.65
    scene.camera=cam
    for loc,sz,energy,col,szy in [((-4,-3,5),3.4,680,(1,.93,.86),5),((3,-2,4),1.1,620,(.76,.88,1),5),
                                 ((-2,3,4),2.4,950,(.77,.89,1),2.4),((4,-2,-1),1.1,38,(1,.8,.7),3.4)]:
        bpy.ops.object.light_add(type='AREA',location=loc); l=bpy.context.object; aim(l)
        l.data.shape='RECTANGLE';l.data.size=sz;l.data.size_y=szy;l.data.energy=energy;l.data.color=col
    scene.world.color=(.13,.17,.24)
    # Narrow neon softboxes reflect in the clear coat without flattening the metal.
    for loc, color in [((-4,1,1),(.1,.85,1)),((3,1,2),(1,.08,.45))]:
        bpy.ops.object.light_add(type='AREA',location=loc); light=bpy.context.object;aim(light)
        light.data.energy=190;light.data.shape='RECTANGLE';light.data.size=.45;light.data.size_y=4
        light.data.color=color

def side_screen(chrome, glass, ink, warm):
    # Narrow vertical screen centered on the left edge of the Pulse shell.
    rounded('Polished bezel',(-.63,0,-.15),(.13,.62,1.98),.06,chrome)
    rounded('OLED',(-.69,0,-.15),(.055,.54,1.86),.027,glass)
    def glyph(t,z,size,m):text_at(t,(-.721,0,z),size,m,-math.pi/2)
    glyph('100',.41,.18,ink);glyph('||',.62,.11,warm);glyph('100',-.56,.17,ink);glyph('P',-.12,.15,warm)
    for z in [.16,-.76]:
        line([(-.72,-.105,z),(-.72,.105,z)],warm,.009)
    for i in range(5):
        angle=i*math.pi/4
        sphere((-.723,.146*math.cos(angle),.57+.12*math.sin(angle)),(.009,.017,.021),warm)

def print_star(x,y,z,r,material):
    verts=[(x,y,z+r),(x+r*.22,y,z+r*.22),(x+r*.8,y,z),(x+r*.22,y,z-r*.22),
           (x,y,z-r),(x-r*.22,y,z-r*.22),(x-r*.8,y,z),(x-r*.22,y,z+r*.22)]
    mesh=bpy.data.meshes.new('Pearl inlay');mesh.from_pydata(verts,[],[list(range(8))]);mesh.materials.append(material)
    bpy.context.collection.objects.link(bpy.data.objects.new('Pearl inlay',mesh))

def target(i):
    col=finishes[i]; gold=i==8
    shell=mat('Anodized alloy beneath clear lacquer',col,.82 if gold else .64,.25,coat=.72)
    surface(shell,.25,.045)
    ink=mat('Pearl white',(.9,.97,1),.24,.22,.25)
    dark=mat('Polished graphite',(.008,.012,.018),.36,.19,coat=.7)
    chrome=mat('Machined trim',(.70,.76,.78),.92,.18)
    surface(chrome,.18,.018)
    amber=mat('Gold diode',(1,.52,.055),.26,.19,.65)
    cyan=mat('Ice diode',(.12,.93,1),.1,.24,.65)
    if i<4:
        rounded('Pulse housing',(0,0,-.16),(1.32,.78,2.10),.245,shell)
        rounded('Bottom machined rail',(0,0,-1.14),(1.18,.66,.095),.04,chrome)
        # Thin smoked cover catches light above the anodized body.
        resin=mat('Translucent tinted polymer',tuple(.14+.42*x for x in col),.06,.14,coat=.85)
        resin.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.74
        rounded('Glossy shell window',(.28,-.39,-.19),(.22,.024,1.36),.011,resin)
        side_screen(chrome,dark,ink,amber)
        text_at('GEEK BAR',(.03,-.396,-.04),.19,ink)
        print_star(.09,-.398,.17,.105,ink);print_star(-.17,-.398,.30,.048,ink);print_star(.16,-.398,-.32,.13,ink)
        text_at('P U L S E',(.04,-.397,-.85),.084,ink)
        mouth=mat('Tinted cap',tuple(max(.002,x*.74) for x in col),.08,.13,coat=.8)
        mouth.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.46
        rounded('Mouth seal',(.13,0,.89),(.60,.48,.09),.045,mouth)
        rounded('Molded mouthpiece',(.13,0,1.04),(.51,.40,.34),.13,mouth)
        rounded('Mouth opening',(.13,.015,1.208),(.29,.18,.022),.01,dark)
    else:
        # Shared curved black glass blends into the colored side rail.
        body=mat('Wraparound display',(.012,.018,.025),.15,.21,coat=.44)
        surface(body,.19,.012)
        nodes=body.node_tree.nodes; links=body.node_tree.links
        tex=nodes.new('ShaderNodeTexCoord');sep=nodes.new('ShaderNodeSeparateXYZ');links.new(tex.outputs['Generated'],sep.inputs[0])
        ramp=nodes.new('ShaderNodeValToRGB');ramp.color_ramp.interpolation='EASE'
        a,b=ramp.color_ramp.elements;a.position=.22;b.position=.248
        a.color=(*col,1);b.color=(.018,.025,.031,1)
        if gold:b.color=(.29,.135,.018,1)
        links.new(sep.outputs['X'],ramp.inputs[0]);links.new(ramp.outputs[0],nodes.get('Principled BSDF').inputs['Base Color'])
        rounded('Pulse X shell',(0,0,-.16),(1.44,.84,2.06),.24,body)
        rounded('Upper gasket',(0,0,.821),(1.25,.69,.12),.06,dark)
        rounded('Brushed bottom trim',(0,0,-1.133),(1.26,.69,.092),.04,chrome)
        rail=mat('Anodized side rail',col,.72,.24,coat=.6);surface(rail,.24,.03)
        rounded('Fluted color rail',(-.624,0,-.16),(.12,.70,1.78),.055,rail)
        tx=text_at('GEEK BAR',(-.47,-.417,-.18),.123,ink);tx.rotation_euler[1]=-math.pi/2
        coords=[(-.17,.37),(.02,.29),(.13,.34),(.04,.12),(.24,.03),(.09,-.12),(.21,-.26),(.37,-.39)]
        line([(x,-.428,z) for x,z in coords],amber,.006)
        for x,z in coords:sphere((x,-.428,z),(.019,.003,.019),amber)
        rng.seed(73)
        for j in range(42):
            x,z=rng.uniform(-.20,.43),rng.uniform(-.62,.49);r=rng.uniform(.003,.009)
            sphere((x,-.427,z),(r,.003,r),amber)
        for k in range(5):
            x=-.1+k*.07
            line([(x,-.428,.58),(x+.022,-.428,.63)],ink,.009)
        text_at('X',(.39,-.426,-.18),.22,cyan if not gold else amber)
        text_at('100',(.32,-.427,-.68),.13,ink)
        ice=mat('Clear cap',(.83,.95,1),.02,.08,coat=.8)
        ice.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.92
        rounded('Black nozzle',(-.20,0,1.023),(.44,.34,.37),.10,dark)
        rounded('Clear mouthpiece surround',(-.20,0,1.03),(.53,.43,.44),.115,ice)
        rounded('Opening',(-.20,0,1.253),(.25,.13,.02),.009,dark)
    studio(-3.4 if i<4 else -2.1)

def bomb():
    dark=mat('Dark ceramic',(.035,.046,.06),.59,.22,coat=.48)
    surface(dark,.27,.09)
    brass=mat('Brass',(.81,.42,.105),.81,.26);ink=mat('Enamel',(.96,.91,.70),.18,.3,.15)
    sphere((0,0,-.13),(1,1,1),dark)
    rounded('Collar',(.12,0,.85),(.42,.39,.30),.11,brass)
    line([(.11,0,.94),(.18,0,1.12),(.41,0,1.20),(.49,0,1.34)],brass,.035)
    # Face decal follows the front of the sphere.
    def decal(x,z):return (x,-math.sqrt(max(.01,1-x*x-(z+.13)**2))-.016,z)
    corners=[(0,.30),(-.35,-.26),(.35,-.26),(0,.30)]
    line([decal(x+(u-x)*k/14,z+(v-z)*k/14) for (x,z),(u,v) in zip(corners,corners[1:]) for k in range(15)],ink,.029)
    line([decal(0,z/100) for z in range(-10,12)],ink,.03);sphere(decal(0,-.18),(.038,.015,.038),ink)
    studio(.45)

for i in range(10):
    bpy.ops.wm.read_factory_settings(use_empty=False)
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=96;scene.cycles.use_denoising=False
    scene.render.resolution_x=480;scene.render.resolution_y=600;scene.render.resolution_percentage=100
    scene.render.film_transparent=True;scene.render.image_settings.file_format='PNG'
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    if i<9:target(i)
    else:bomb()
    scene.render.filepath=str(out/f'target-{i}.png')
    bpy.ops.render.render(write_still=True)
