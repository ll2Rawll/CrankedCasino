"""Rebuild original Beat Bloom animated centerpieces.
BEAT_ART_WORK=/tmp/beat-art blender -b -t 4 -P tools/bake-beat-art.py
python tools/pack-beat-art.py --work /tmp/beat-art
"""
from pathlib import Path
import math
import os
import tempfile
import bpy
from mathutils import Vector

WORK = Path(os.environ.get('BEAT_ART_WORK', str(Path(tempfile.gettempdir()) / 'beat-art')))
WORK.mkdir(parents=True, exist_ok=True)
TAU = math.tau

def material(name, color, metal=0, rough=.21, coat=.35, transmission=0, emission=0, foil=False):
    m=bpy.data.materials.new(name);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    for k,v in {'Base Color':(*color,1),'Metallic':metal,'Roughness':rough,'Coat Weight':coat,
                'Coat Roughness':.12,'Transmission Weight':transmission,'Emission Color':(*color,1),
                'Emission Strength':emission,'Thin Film Thickness':480 if foil else 0}.items():
        if k in bs.inputs:bs.inputs[k].default_value=v
    return m

def mesh(name,verts,faces,mat):
    m=bpy.data.meshes.new(name);m.from_pydata(verts,[],faces);m.update()
    obj=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(obj);obj.data.materials.append(mat)
    for p in m.polygons:p.use_smooth=True
    return obj

def curve(name,pts,r,mat,cyclic=False):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=1;c.bevel_depth=r;c.bevel_resolution=3
    s=c.splines.new('POLY');s.points.add(len(pts)-1)
    for v,xyz in zip(s.points,pts):v.co=(*xyz,1)
    s.use_cyclic_u=cyclic
    obj=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(obj);c.materials.append(mat)
    return obj

def orb(pos,scale,mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=24,location=pos)
    o=bpy.context.object;o.scale=scale;o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    return o

def ring(pos,major,minor,mat,axis=None):
    bpy.ops.mesh.primitive_torus_add(location=pos,major_segments=100,minor_segments=10,major_radius=major,minor_radius=minor)
    o=bpy.context.object;o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    if axis is not None:o.rotation_euler=Vector(axis).to_track_quat('Z','Y').to_euler()
    return o

def cylinder(pos,r,h,mat,axis=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=h,location=pos)
    o=bpy.context.object;o.data.materials.append(mat)
    # Flat ends and smooth side faces.
    for p in o.data.polygons:p.use_smooth=len(p.vertices)==4
    b=o.modifiers.new('Rolled edges','BEVEL');b.width=min(h*.35,.025);b.segments=3
    o.modifiers.new('Surface normals','WEIGHTED_NORMAL')
    if axis is not None:o.rotation_euler=Vector(axis).to_track_quat('Z','Y').to_euler()
    return o

def loft_petal(angle,base,height,length,width,opening,mat,edge,kind):
    # Cross-sections are transverse to the stem. As petals unfurl, both their
    # curvature and radial reach change, while their root remains at the hinge.
    def surface(t,u):
        shape=math.sin(math.pi*t)**(.66 if kind=='sugar' else .75)
        reach=length*(.08*t+.92*opening*t**1.6)+.1*math.sin(math.pi*t)
        climb=height*(t*(1-.39*opening)+.085*math.sin(math.pi*t)+.08*opening*t*t)
        if kind=='sugar':
            climb+=.18*opening*math.sin(math.pi*t);reach+=.11*opening*math.sin(2*math.pi*t)
        bowl=.14*u*u*shape
        radius=base+reach+.06*shape
        across=u*width*shape
        z=climb+bowl+(.05*math.sin(2*math.pi*t)*u if kind=='sugar' else 0)
        return (radius*math.cos(angle)-across*math.sin(angle),radius*math.sin(angle)+across*math.cos(angle),z)
    verts=[];faces=[];n=20;m=10
    for i in range(n+1):
        for j in range(m+1):verts.append(surface(.003+.994*i/n,2*j/m-1))
    for i in range(n):
        for j in range(m):
            a=i*(m+1)+j;faces.append((a,a+m+1,a+m+2,a+1))
    o=mesh('Pressed glass petal',verts,faces,mat)
    solid=o.modifiers.new('Polished glass thickness','SOLIDIFY');solid.thickness=.021
    curve('Refractive petal lip',[surface(.003+.994*i/n,-1) for i in range(n+1)]+[surface(.003+.994*i/n,1) for i in reversed(range(n+1))],.013,edge,True)
    curve('Central rib',[surface(.015+.90*i/n,0) for i in range(n+1)],.015,edge)
    for side in [-1,1]:
        curve('Etched petal vein',[surface(.18+.72*i/n,side*.50*math.sin(math.pi*(i/n)*.78)) for i in range(n+1)],.006,edge)

def base(gold,chrome,ink):
    cylinder((0,0,-.24),.39,.07,chrome);ring((0,0,-.20),.33,.035,gold)
    orb((0,0,-.10),(.29,.29,.19),ink);ring((0,0,-.04),.28,.021,chrome)

def lotus(world,t):
    gold=material('Rose alloy',(1,.46,.20),.76);silver=material('Reflective nickel',(.82,.85,.94),.91,.16)
    ink=material('Bass cone',(.016,.013,.031),.36,.30)
    if world=='garden':
        palette=[(.85,.019,.24),(.012,.62,.84),(.68,.12,.73)]
        edge_colors=[(1,.28,.56),(.21,.90,1),(.90,.49,.94)]
    else:
        palette=[(1,.21,.30),(.75,.86,.055),(.13,.68,.76)]
        edge_colors=[(1,.63,.71),(.94,1,.36),(.56,1,.90)]
    colors=[material('Iridescent glass',c,.26,.19,.77,.25,.04,True) for c in palette]
    rims=[material('Petal seam',c,.64,.18,.45,0,.10,True) for c in edge_colors]
    base(gold,silver,ink)
    for i in range(8):
        a=i*TAU/8+.11
        loft_petal(a,.18,1.55,1.58,.38,.18+.82*t,colors[i%2],rims[i%2],world)
    for i in range(6):
        a=(i+.47)*TAU/6
        loft_petal(a,.18,1.35,1.01,.30,.13+.72*t,colors[(i+1)%3],rims[(i+1)%3],world)
    if world=='garden':
        axis=Vector((0,-.77,.64));pos=Vector((0,0,.88+.42*t));end=pos+axis*.055
        cylinder(pos,.45,.10,ink,axis)
        for i in range(8):ring(end+axis*.001*i,.19+i*.033,.007,rims[(i//4)%3] if i in [0,7] else ink,axis)
        ring(end,.46,.021,silver,axis);ring(end,.42,.012,gold,axis)
        orb(end+axis*.035,(.145,.14,.145),rims[1])
    else:
        core=(0,0,.85+.48*t)
        orb(core,(.33,.33,.39),material('Pearl heart',(1,.55,.72),.38,.14,.83,.16,.05,True))
        for i in range(3):
            axis=(.85*math.sin(i*TAU/3),-.70,.75*math.cos(i*TAU/3)+.1)
            ring(core,.41+.22*t,.034,rims[i],axis)
        # Two spun glass curls and suspended candy beads give Sugar Sky its own silhouette.
        for side in [-1,1]:
            points=[]
            for j in range(48):
                v=j/47
                points.append((side*(.12+(.19+.87*t)*v),-.07+.15*math.sin(math.pi*v),
                               .18+.98*math.sin(1.47*math.pi*v/2)+v*.12))
            curve('Candy glass curl',points,.035,colors[2])
            tip=points[-1];orb(tip,(.064,.064,.079),rims[1])
        for i in range(7):
            angle=TAU*i/7
            orb((.50*math.cos(angle),.50*math.sin(angle),.45+.16*t),(.045,.045,.052),rims[1])

def turntable(t):
    chrome=material('Chrome edge',(.77,.80,.88),.94,.16)
    gold=material('Lathed brass',(.87,.34,.067),.87,.20)
    ink=material('Pressed vinyl',(.014,.004,.028),.30,.22)
    shell=material('Plum powder coat',(.29,.055,.43),.69,.20,.51,0,0,True)
    fire=material('Amber lens',(1,.42,.05),.46,.17,.65,0,.12)
    base(gold,chrome,ink)
    # Hinged segments of a segmented record sleeve open radially.
    for i in range(8):
        a=i*TAU/8;spread=.18+.80*t
        verts=[];faces=[]
        def pt(j,k):
            r=.28+(1.13*spread+.17)*j;angle=a+(.28+.07*j)*k
            return r*math.cos(angle),r*math.sin(angle),.04+j*(1.03-.83*t)+.07*math.sin(j*math.pi)
        for j in range(9):
            for k in range(9):verts.append(pt(j/8,k/4-1))
        for j in range(8):
            for k in range(8):
                z=j*9+k;faces.append((z,z+9,z+10,z+1))
        obj=mesh('Segmented record sleeve',verts,faces,shell if i%2 else ink)
        solid=obj.modifiers.new('Stamped body','SOLIDIFY');solid.thickness=.08
        curve('Radii',[pt(j/12,-1) for j in range(13)]+[pt(1,k/6-1) for k in range(13)]+[pt(j/12,1) for j in reversed(range(13))],.017,chrome)
        for j in [0.58,.64,.77,.83,.89,.94]:
            curve('Vinyl grooves',[pt(j,k/8-1) for k in range(17)],.008,gold if j==.94 else shell)
    axis=Vector((.06,-.60,.80)).normalized();pivot=Vector((0,0,.72+.65*t));end=pivot+axis*.03
    cylinder(pivot,.76,.065,ink,axis);ring(end,.747,.015,chrome,axis)
    for j in range(13):
        ring(end,.29+.033*j,.006, gold if j in [1,11] else shell,axis)
    cylinder(end,.251,.030,fire,axis);cylinder(end+axis*.023,.053,.025,ink,axis)
    for i in [-1,1]:
        curve('Counterweighted tonearm',[(.43*i,.26,.01),(.71*i,.27,.31),(1.04*i,.12,.54+.45*t),(.82*i,-.22,.72+.52*t)],.026,chrome)
        orb((.82*i,-.22,.72+.52*t),(.085,.11,.05),fire)

def aim(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()

def studio(scene):
    bpy.ops.object.camera_add(location=(.14,-8.2,3.25));cam=bpy.context.object;aim(cam,(0,0,.68))
    cam.data.type='ORTHO';cam.data.ortho_scale=4.0;scene.camera=cam
    for xyz,energy,color,size,height in [((-3.4,-4,5.3),550,(.83,.91,1),2.5,4.5),((3.7,-1,4),830,(1,.62,.4),1.1,4.7),
        ((-.6,2.7,2.7),750,(.43,.82,1),3,.8),((.5,-4,-.35),110,(1,.82,.9),2.4,1.1)]:
        bpy.ops.object.light_add(type='AREA',location=xyz);l=bpy.context.object;aim(l,(0,0,.5))
        l.data.shape='RECTANGLE';l.data.energy=energy;l.data.color=color;l.data.size=size;l.data.size_y=height
    scene.world.color=(.28,.26,.34)

for name in os.environ.get('BEAT_WORLDS','garden,chrome,sugar').split(','):
    for frame in range(5):
        bpy.ops.wm.read_factory_settings(use_empty=False)
        bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
        scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=512;scene.cycles.use_denoising=False
        scene.render.resolution_x=scene.render.resolution_y=512;scene.render.resolution_percentage=100;scene.render.film_transparent=True
        scene.render.image_settings.file_format='PNG';scene.view_settings.view_transform='AgX'
        if name=='chrome':turntable(frame/4)
        else:lotus(name,frame/4)
        studio(scene);scene.render.filepath=str(WORK/f'{name}-{frame}.png')
        bpy.ops.render.render(write_still=True)
