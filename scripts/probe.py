"""Run blender -b --factory-startup --python-exit-code 1 -P probe.py in the staged folder."""
import bpy
from math import pi, sin, cos, asin
from mathutils import Vector
from pathlib import Path
import json
import sys

src = Path(__file__).parent
out = src / 'baked'
out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
preview = '--preview' in sys.argv
if not preview:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == 'OPTIX'
    print("OptiX devices", [d.name for d in prefs.devices if d.use], flush=True)
    assert any(d.use for d in prefs.devices)
    scene.cycles.device = 'GPU'
scene.cycles.max_bounces = 6
scene.cycles.use_denoising = not preview
scene.render.resolution_x = 512 if preview else 1024
scene.render.resolution_y = scene.render.resolution_x//2
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'HDR'
scene.render.filepath = str(out / 'imperial.hdr')
scene.world = bpy.data.worlds.new("Roman sky")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = (.83, 1.12, 1.63, 1)
bg.inputs[1].default_value = 1.15
camera = bpy.data.cameras.new("Mirror")
view = bpy.data.objects.new("Mirror",camera)
scene.collection.objects.link(view)
scene.camera = view
view.location = (0, .8, 4.1)
view.rotation_euler = Vector((1,0,0)).to_track_quat('-Z','Y').to_euler()
camera.type = 'PANO'
camera.panorama_type = 'EQUIRECTANGULAR'

def material(name,color):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = .86
    return mat


def mesh(name, vertices, faces, mat, uvs=None):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(vertices, [], faces)
    geo.update()
    if uvs:
        layer = geo.uv_layers.new()
        for loop in geo.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new(name,geo)
    scene.collection.objects.link(obj)
    geo.materials.append(mat)
    return obj


stone = material("Carved marble",(.42,.34,.25))
tex = stone.node_tree.nodes.new("ShaderNodeTexImage")
tex.image = bpy.data.images.load(str(src / "flavian-empty.webp"))
stone.node_tree.links.new(tex.outputs["Color"],stone.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
data = json.loads((src/'bowl.json').read_text())
def chunks(items, n):
    return list(zip(*([iter(items)]*n)))
mesh("Arcades",[(x,-z,y) for x,y,z in chunks(data["position"],3)],
     chunks(data['index'],3),stone,chunks(data["tex"],2))
# Gallery back wall, below and behind the modeled seating banks.
verts, faces, uv = [],[],[]
profile=[(25,0,0),(25,4.3,.20),(28.45,7.44,.33),(31.2,9.6,.43),(35.1,12.8,.56),(39.85,17.5,.735),(41.4,21.7,.876)]
for i in range(209):
    a = 2*pi*i/208
    for j,(r,h,v) in enumerate(profile):
        p = len(verts)
        verts.append((r*sin(a),r*cos(a),h))
        uv.append((.5+asin(sin(a))/pi,v))
        if i and j:
            k = len(profile)
            faces.append((p-k-1,p-1,p,p-k))
mesh("Gallery",verts,faces,stone,uv)
bpy.ops.mesh.primitive_plane_add(size=90)
bpy.context.object.data.materials.append(material("Sand",(.51,.324,.156)))
canvas = material("Canvas",(.68,.48,.27))
for i in range(42):
    if i%7==3:
        continue
    start = 2*pi*(i+.01)/42
    end = 2*pi*(i+.99)/42
    mesh("Sail",[(r*sin(a),r*cos(a),h) for r,h,a in
                 [(19.8,20,start),(37.5,26.7,start),(37.5,26.7,end),(19.8,20,end)]],[(0,1,2,3)],canvas)
bpy.ops.object.light_add(type="SUN")
sun = bpy.context.object
sun.data.energy = 5.2
sun.data.angle = .036
direction = Vector((-16,16,20)).normalized()
sun.rotation_euler = (-direction).to_track_quat('-Z','Y').to_euler()
# Finite disc in the reflection map, at the same direction as the key.
bpy.ops.mesh.primitive_uv_sphere_add(radius=1.55, location=view.location+direction*85)
disc = bpy.context.object
disc.visible_shadow = False
glare = material("Solar disc",(0,0,0))
node = glare.node_tree.nodes.get("Principled BSDF")
node.inputs["Emission Color"].default_value = (1,.86,.67,1)
node.inputs["Emission Strength"].default_value = 220
disc.data.materials.append(glare)

# Build linked instances of the same six meshes. Each measured surface is
# smaller than a centimetre and faces inward and upward at the viewer's
# shoulder. This captures canopy and gallery shade, stair and robe bounce.
robe = material("Linen", (.28, .21, .15))
nodes = robe.node_tree.nodes
info = nodes.new("ShaderNodeObjectInfo")
robe.node_tree.links.new(info.outputs["Color"],nodes.get("Principled BSDF").inputs["Base Color"])
models=[]
for i, model in enumerate(data['actors']):
    proxy = bpy.data.meshes.new("Patron %d"%i)
    proxy.from_pydata([(x,-z,y) for x,y,z in chunks(model["position"],3)],[],
                      chunks(model["index"],3))
    proxy.materials.append(robe)
    models.append(proxy)

def linear(x):
    return ((x/255+.055)/1.055)**2.4

positions, samples=[], []
for seat in data["people"]:
    actor=bpy.data.objects.new("Patron",models[seat["variant"]])
    actor.location=(seat["x"],-seat["z"],seat["y"])
    actor.rotation_euler[2]=seat["yaw"]
    actor.scale=(seat["width"],seat["width"],seat["scale"])
    actor.color=tuple(linear((seat["dye"]>>k)&255) for k in [16,8,0])+(1.,)
    scene.collection.objects.link(actor)
    normal=Vector((-seat["x"],seat["z"],0.)).normalized()
    right=Vector((-normal.y,normal.x,0.))
    above=Vector((0,0,1))
    center=Vector(actor.location)+normal*.212+above*seat["scale"]*1.42
    start=len(positions)
    positions.extend([center,center+right*.008,center+above*.006-normal*.008])
    samples.append((start,start+1,start+2))

sensors=mesh("Diffuse meters",positions,samples,material("White",(1.,1.,1.)))
colors=sensors.data.color_attributes.new(name="Light",type="FLOAT_COLOR",domain="POINT")
sensors.data.color_attributes.active_color=colors
bpy.ops.object.select_all(action='DESELECT')
sensors.select_set(True)
bpy.context.view_layer.objects.active=sensors
scene.cycles.samples=2 if preview else 192
scene.render.bake.target='VERTEX_COLORS'
bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},target='VERTEX_COLORS')
import struct
values=[]
for j in range(0,len(colors.data),3):
    for k in range(3):
        values.append(sum(v.color[k] for v in colors.data[j:j+3])/3)
print("Indirect and direct samples",len(values)//3,min(values),sum(values)/len(values),max(values),flush=True)
assert max(values)>.05
(out/'seats.bin').write_bytes(struct.pack('<%df'%len(values),*values))
bpy.data.objects.remove(sensors,do_unlink=True)
scene.cycles.samples=2 if preview else 512
bpy.ops.render.render(write_still=True)
