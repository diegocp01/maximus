"""Build the imperial standard. Run with blender -b --factory-startup -P scripts/aquila.py."""
import math
import random
from pathlib import Path

import bpy
from mathutils import Vector, noise

OUTPUT = Path(__file__).resolve().parents[1] / "static/assets/arena/aquila.glb"
rng = random.Random(34)
vertices, faces, colors = [], [], []
gold = Vector((0.94, 0.56, 0.18))
brass = Vector((0.67, 0.325, 0.071))
dark = Vector((0.115, 0.052, 0.015))
front = Vector((0, 0, 1))
right = Vector((1, 0, 0))


def add(p, tint):
    # Author in the Y-up game frame, with +Z facing out into the arena.
    vertices.append((p.x, -p.z, p.y))
    wear = noise.noise(p * 8.9) * 0.26 + rng.uniform(-0.10, 0.10)
    oxide = max(0, noise.noise(p * 7.8) - 0.12) * 0.71
    color = (tint * (1 + wear)).lerp(Vector((0.08, 0.15, 0.104)), oxide)
    colors.extend((*color, 1.0))


def circle(n):
    return [(math.cos(i * math.tau / n), math.sin(i * math.tau / n), 1.0) for i in range(n)]


def sweep(rows, tint, shape, frame="level"):
    """Loft closed sections. Rows give center, two radii and local gilding."""
    n = len(shape)
    start = len(vertices)
    for i, (center, width, depth, tone) in enumerate(rows):
        if frame == "level":
            u, v = right, -front
        else:
            tangent = (rows[min(i + 1, len(rows) - 1)][0] - rows[max(i - 1, 0)][0]).normalized()
            u = front.cross(tangent).normalized() if frame == "flat" else tangent.cross(right).normalized()
            v = tangent.cross(u)
        for x, y, value in shape:
            add(center + u * (x * width) + v * (y * depth), tint * (tone * value))
        if i:
            for j in range(n):
                a = start + (i - 1) * n + j
                b = start + (i - 1) * n + (j + 1) % n
                faces.append((a, b, b + n, a + n))
    faces.append(tuple(reversed(range(start, start + n))))
    end = len(vertices)
    faces.append(tuple(range(end - n, end)))


def profile(rows, tint, n=20):
    sweep([(Vector((x, y, z)), w, d, k) for x, y, z, w, d, k in rows], tint, circle(n))


def wire(points, tint, n=8, frame="flat"):
    sweep([(Vector(p[:3]), p[3], p[4] if len(p) > 4 else p[3], 1) for p in points],
          tint, circle(n), frame)


def ovoid(x, y, z, w, h, d, tint, n=14, bands=8):
    rows = []
    for i in range(bands + 1):
        a = (i / bands - 0.5) * 3.11
        r = math.cos(a)
        rows.append((x, y + h * math.sin(a), z, w * r, d * r, 0.91 + 0.09 * math.sin(a)))
    profile(rows, tint, n)


# A shallow convex back, deep chiseled margins, then two planes meeting at
# the raised quill. The varying width profiles separate flight and body feathers.
vane = [(-1, 0, .38), (-.60, -.48, .54), (.67, -.45, .54), (1, 0, .39),
        (.88, .55, .93), (.12, .77, .74), (0, 1.31, 1.20), (-.14, .77, .78), (-.92, .53, 1)]
flight = [(0, .28), (.18, .70), (.37, .91), (.58, 1), (.76, .92), (.90, .64), (.97, .37), (1, .045)]
plume = [(0, .21), (.31, .74), (.56, 1), (.74, .91), (.92, .53), (1, .04)]


def feather(root, tip, radius, bend, tint, long=False, quill=False):
    rows = []
    for t, r in flight if long else plume:
        s = t * (1 - t) * 4
        p = Vector(root).lerp(Vector(tip), t) + Vector(bend) * s
        rows.append((p, r * radius, radius * (.19 + .18 * r), .30 + .66 * math.sin(t * 2.57)))
    sweep(rows, tint * rng.uniform(.9, 1.05), vane, "flat")
    if quill:
        # Follow the highest point of the chased ridge, tapering into the tip.
        wire([(*p.xy, p.z + d*1.28, .009*w/radius) for p,w,d,_ in rows[1:]], gold, 6)


def wing(side):
    # A single sloping shoulder blends the three ranks of overlapping feathers.
    joint = [(.14, 1.065, -.04, .21, .10), (.29, 1.17, -.02, .25, .115),
             (.50, 1.32, -.02, .205, .109), (.73, 1.414, -.03, .162, .093),
             (1.07, 1.51, -.06, .078, .053), (1.40, 1.59, -.10, .02, .02)]
    wire([(x * side, *p) for x, *p in joint], brass * .66, 16)
    tips = [(.355, .535), (.462, .54), (.576, .561), (.69, .592),
            (.815, .644), (.952, .706), (1.088, .785), (1.234, .889),
            (1.378, 1.012), (1.512, 1.148), (1.618, 1.30),
            (1.695, 1.46), (1.754, 1.624), (1.773, 1.797)]
    # The leading primaries have long, slightly upturned tips. The shorter
    # secondaries form a rounded fan behind the flanks.
    for i, (x, y) in enumerate(tips):
        t = i / (len(tips) - 1)
        start = (.153 + .40 * t * t, 1.13 + .383 * t, -.081 - .044 * t)
        for j, length in enumerate((1, .65, .365)):
            root = (side * start[0], start[1], start[2] + j * .086)
            end_x = start[0] + (x - start[0]) * length
            end_y = start[1] + (y - start[1]) * length - .06 * t * length * j
            end_z = -.12 + .018 * t + .090 * j + .017 * math.sin(math.pi * t)
            radius = (.077 + .055 * t) * (1, .77, .53)[j]
            offset = (-side * .026 * (1 - t) * length, -(.018 + .085 * t**3) * length, .044)
            feather(root, (side * end_x, end_y, end_z), radius, offset,
                    gold * (.93, .83, .97)[j], long=j == 0, quill=j < 2)
    crest = [(.155,1.288,.072,.061), (.308,1.344,.084,.069), (.431,1.470,.075,.084),
             (.567,1.548,.055,.071), (.727,1.556,.040,.066), (.921,1.574,.021,.053),
             (1.19,1.615,-.003,.028), (1.455,1.661,-.04,.008)]
    wire([(x * side, *p) for x, *p in crest], brass, 12)
    wire([(x * side, y + r*.57, z + r*.86, r*.23) for x,y,z,r in crest], gold)
    for i in range(10):
        t = i / 9
        x = .215 + .76 * t
        y = 1.347 + .21 * min(1, t * 2.5) + .027 * t
        feather((side*x, y, .111 - .05*t),
                (side*(x+.118+.079*t), y-.176+.17*t, .133-.07*t),
                .068 - .027*t, (0, .02, .022), gold)


def plinth():
    profile([(0,y,0,r,r,k) for y,r,k in [
        (0,.243,.58), (.012,.251,.85), (.027,.25,.94), (.038,.204,.76),
        (.048,.20,.36), (.061,.198,.63), (.074,.228,1), (.092,.224,.91),
        (.109,.171,.74), (.125,.16,.42), (.141,.174,.88), (.152,.15,.94),
    ]], gold, 32)
    ovoid(0, .246, 0, .187, .185, .187, brass, 28, 16)
    profile([(0,y,0,r,r,k) for y,r,k in [
        (.225,.188,.55), (.23,.195,1), (.239,.192,.62), (.258,.195,.85),
        (.266,.196,1), (.271,.185,.42),
    ]], gold, 30)
    for i in range(18):
        a = i * math.tau / 18
        ovoid(.193 * math.cos(a), .248, .193 * math.sin(a), .01, .012, .01, gold, 7, 4)


def talons(side):
    x = side * .116
    # Hock set behind the shin, closing toes and hooked nail tips.
    wire([(side*.103,.804,.01,.103), (x,.681,.038,.086), (x,.615,.004,.051),
          (x,.536,.079,.042), (side*.10,.449,.098,.041), (side*.089,.406,.089,.047)],
         brass, 11, "side")
    for i in (-1, 0, 1):
        a = side * (.087 + i*.036)
        b = side * (.101 + i*.061)
        shift = -.034*i
        wire([(x,.439,.081,.027), (a,.417+shift,.088,.027),
              (b,.385+shift,.119,.023), (b,.358+shift,.127,.017),
              (b,.342+shift,.122,.012)], gold, 8, "side")
        wire([(b,.357+shift,.126,.017), (b,.328+shift,.126,.012),
              (b,.312+shift,.108,.001)], dark, 7, "side")
    for j in range(3):
        feather((side*(.04+j*.054),.90,.127), (side*(.086+j*.056),.577+.05*j,.113),
                .059, (side*.025,0,.035), gold)


def breast():
    for i in range(-4,5):
        feather((.023*i,.865,-.124), (.091*i,.164+.04*abs(i),-.124),
                .069, (0,0,-.061), brass, True)
    profile([(0, .608, -.05, .090, .067, .59), (0, .703, 0, .15, .118, .84),
             (0, .85, .04, .203, .151, .91), (0, 1.04, .066, .266, .178, .73),
             (0, 1.19, .061, .265, .165, .74), (0, 1.30, .05, .204, .129, .77),
             (0, 1.40, .065, .131, .105, .80), (-.018,1.542,.084,.126,.104,.75)], brass)
    for j,(top, width, depth) in enumerate([
        (.867,.157,.198), (.974,.20,.229), (1.073,.228,.256),
        (1.167,.229,.251), (1.264,.219,.226), (1.356,.17,.181),
    ]):
        count = (5,6,7,8,7,6)[j]
        for i in range(count):
            t = i*2/(count-1)-1
            x = width*t
            z = depth - t*t*.079
            y = top + abs(t)*.049
            feather((x*.8,y,z-.061),
                    (x*1.04,y-.18-.042*(1-abs(t)),z + (.064 if j>=4 else .018)),
                    .053, (x*.025,0,.032), gold * (.79 + j*.033))


def head():
    # Proud profile turned to the eagle's right, pronounced brow and hooked bill.
    profile([(0,1.275,.055,.163,.139,.72),(.002,1.398,.075,.136,.135,.84),
             (-.021,1.50,.090,.128,.138,.93),(-.057,1.582,.105,.153,.135,.93),
             (-.073,1.654,.109,.139,.119,1),(-.064,1.707,.106,.105,.096,1),
             (-.064,1.734,.106,.057,.063,.97),(-.061,1.742,.102,.016,.018,1)], gold, 22)
    for j in range(7):
        x=-.14+j*.046
        z=.229-(x+.021)**2*3.5
        feather((x-.026,1.61,z-.087), (x*1.32,1.134+.119*abs(x)*6,z+.06),
                .049,(.010,0,.027),gold)
    for side in (1,-1):
        z=.105+side*.101
        ovoid(-.158,1.626,z,.039,.034,.02,dark,12,8)
        ovoid(-.165,1.628,z+side*.016,.014,.014,.007,gold,10,6)
        ovoid(-.169,1.628,z+side*.022,.007,.009,.003,dark,9,5)
        wire([(-.215,1.642,z-.015*side,.014),(-.164,1.66,z+.009*side,.024),
              (-.115,1.676,z+.015*side,.022),(-.043,1.677,z+.006*side,.004)],gold)
    wire([(-.165,1.585,.111,.074,.081),(-.222,1.604,.114,.053,.067),
          (-.275,1.61,.118,.039,.05),(-.320,1.59,.12,.028,.031),
          (-.336,1.552,.12,.019,.018),(-.332,1.519,.12,.002,.004)], gold, 12)
    wire([(-.156,1.545,.106,.044,.059),(-.237,1.549,.116,.021,.041),
          (-.302,1.558,.119,.004,.006)],brass)
    wire([(-.179,1.550,.166,.006),(-.241,1.562,.161,.007),(-.30,1.568,.14,.002)],dark,6)
    ovoid(-.247,1.618,.168,.013,.006,.006,dark,8,5)


def export():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("Chased bronze")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    mesh.polygons.foreach_set("use_smooth", [True]*len(mesh.polygons))
    patina = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="POINT")
    patina.data.foreach_set("color", colors)
    mesh.color_attributes.active_color = patina
    material = bpy.data.materials.new("Weathered gold leaf")
    if not material.node_tree:
        material.use_nodes = True
    material.use_backface_culling = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1,1,1,1)
    bsdf.inputs["Metallic"].default_value = .77
    bsdf.inputs["Roughness"].default_value = .34
    mesh.materials.append(material)
    statue = bpy.data.objects.new("Aquila", mesh)
    bpy.context.collection.objects.link(statue)
    mesh.calc_loop_triangles()
    print(len(mesh.loop_triangles), "triangles,", tuple(statue.dimensions))
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_texcoords=False)


if __name__ == "__main__":
    for side in (-1, 1):
        wing(side)
        talons(side)
    breast()
    head()
    plinth()
    export()
