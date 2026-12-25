"""Renders the logo's life ring. Run: blender -b --factory-startup --python life_ring.py -- OUT.png SIZE"""
import math
import sys

import bpy
import numpy as np
from mathutils import Vector

OUT, SIZE = sys.argv[-2], int(sys.argv[-1])
RADIUS, THICK, DEEP = 1.0, 0.30, 0.25
BANDS, BAND_HALF = [45, 135, 225, 315], 14
ROPE, STRAND = 0.030, 0.027
FRAME = 3.1

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mesh(name, verts, faces, material, smooth=True):
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(v) for v in verts], [], faces)
    if smooth:
        data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    data.materials.append(material)
    body = bpy.data.objects.new(name, data)
    scene.collection.objects.link(body)
    return body

def material(name, colour, roughness, build=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*colour, 1)
    shader.inputs["Roughness"].default_value = roughness
    if build:
        build(m.node_tree, shader)
    return m

def noise(tree, scale, detail=6):
    node = tree.nodes.new("ShaderNodeTexNoise")
    node.inputs["Scale"].default_value, node.inputs["Detail"].default_value = scale, detail
    place = tree.nodes.new("ShaderNodeTexCoord")
    tree.links.new(place.outputs["Object"], node.inputs["Vector"])
    return node.outputs["Fac"]

def weathered(clean, worn, scale, bumps):
    def build(tree, shader):
        ramp = tree.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.36, 0.56
        ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*worn, 1), (*clean, 1)
        tree.links.new(noise(tree, scale), ramp.inputs["Fac"])
        tree.links.new(ramp.outputs["Color"], shader.inputs["Base Color"])
        last = None
        for size, strength, distance in bumps:
            bump = tree.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = strength, distance
            tree.links.new(noise(tree, size), bump.inputs["Height"])
            if last:
                tree.links.new(last.outputs["Normal"], bump.inputs["Normal"])
            last = bump
        tree.links.new(last.outputs["Normal"], shader.inputs["Normal"])
    return build

paint = material("paint", (0.86, 0.83, 0.75), 0.38, weathered((0.88, 0.85, 0.77), (0.70, 0.64, 0.53), 3.2, [(5, 0.25, 0.03), (60, 0.18, 0.006)]))
canvas = material("canvas", (0.62, 0.05, 0.025), 0.72, weathered((0.66, 0.055, 0.028), (0.44, 0.032, 0.02), 5, [(9, 0.3, 0.03), (140, 0.4, 0.006)]))
hemp = material("hemp", (0.70, 0.58, 0.38), 0.85, weathered((0.78, 0.68, 0.48), (0.52, 0.40, 0.23), 9, [(120, 0.5, 0.006)]))
thread = material("thread", (0.85, 0.80, 0.68), 0.7)

def tube(angles, swell, name, mat, closed):
    around = np.linspace(0, 2 * math.pi, 96, endpoint=False)
    verts = []
    for i, a in enumerate(angles):
        grow = swell(i / (len(angles) - 1), around) if swell else 0
        r, z = RADIUS + (THICK + grow) * np.cos(around), (DEEP + grow) * np.sin(around)
        verts += [(math.cos(a) * p, math.sin(a) * p, q) for p, q in zip(r, z)]
    n, faces = len(around), []
    for i in range(len(angles) if closed else len(angles) - 1):
        j = (i + 1) % len(angles)
        faces += [(i * n + k, j * n + k, j * n + (k + 1) % n, i * n + (k + 1) % n) for k in range(n)]
    return mesh(name, verts, faces, mat)

tube(np.linspace(0, 2 * math.pi, 361)[:-1], None, "ring", paint, True)

rng = np.random.default_rng(4)
for band in BANDS:
    a, b = math.radians(band - BAND_HALF), math.radians(band + BAND_HALF)
    phase = rng.uniform(0, 6.3, 3)
    def swell(t, around, phase=phase):
        edge = min(t, 1 - t)
        hem = 0.012 * math.exp(-((edge - 0.05) / 0.035) ** 2)
        wrinkle = 0.0035 * np.sin(5 * around + phase[0] + 9 * t) * math.sin(math.pi * t) + 0.002 * np.sin(11 * around + phase[1] - 14 * t)
        return np.full_like(around, -0.004 if edge == 0 else 0.017 + hem) + (wrinkle if edge else 0)
    tube(np.linspace(a, b, 60), swell, "band", canvas, False)
    for side in (0.115, 0.885):
        angle = a + (b - a) * side
        for k in np.arange(0, 2 * math.pi, 0.115):
            verts, faces = [], []
            points = []
            for s in np.linspace(-0.5, 0.5, 7):
                w = k + 0.068 * s
                lift = 0.019 + 0.006 * (1 - (2 * s) ** 2)
                r = RADIUS + (THICK + lift) * math.cos(w)
                points.append((math.cos(angle) * r, math.sin(angle) * r, (DEEP + lift) * math.sin(w)))
            curve = bpy.data.curves.new("stitch", "CURVE")
            curve.dimensions, curve.bevel_depth, curve.bevel_resolution, curve.use_fill_caps = "3D", 0.0055, 2, True
            line = curve.splines.new("POLY")
            line.points.add(len(points) - 1)
            for p, q in zip(line.points, points):
                p.co = (*q, 1)
            curve.materials.append(thread)
            scene.collection.objects.link(bpy.data.objects.new("stitch", curve))

def rope_centre(a):
    to_band = min(abs((math.degrees(a) - b + 180) % 360 - 180) for b in BANDS)
    slack = max(0.0, (to_band - BAND_HALF) / (45 - BAND_HALF))
    out = 0.010 + 0.115 * math.sin(math.pi / 2 * min(slack, 1)) ** 0.9 if slack else 0.010
    droop = -0.03 * math.sin(math.pi / 2 * min(slack, 1))
    r = RADIUS + THICK + ROPE + out
    return Vector((math.cos(a) * r, math.sin(a) * r + droop, 0.05))

TURNS = 74
for strand in range(3):
    curve = bpy.data.curves.new("strand", "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", STRAND, 5
    line = curve.splines.new("POLY")
    steps = 3600
    line.points.add(steps - 1)
    line.use_cyclic_u = True
    for i in range(steps):
        a = 2 * math.pi * i / steps
        centre, ahead = rope_centre(a), rope_centre(a + 0.004)
        along = (ahead - centre).normalized()
        up = Vector((0, 0, 1))
        side = along.cross(up)
        twist = a * TURNS + strand * 2 * math.pi / 3
        line.points[i].co = (*(centre + ROPE * (math.cos(twist) * side + math.sin(twist) * up)), 1)
    curve.materials.append(hemp)
    scene.collection.objects.link(bpy.data.objects.new("strand", curve))

def light(name, at, size, power, colour):
    data = bpy.data.lights.new(name, "AREA")
    data.size, data.energy, data.color = size, power, colour
    lamp = bpy.data.objects.new(name, data)
    lamp.location = at
    lamp.rotation_euler = (-Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(lamp)

light("sun", (-3.2, 4.2, 2.9), 0.7, 560, (1.0, 0.93, 0.82))
light("sky", (3.5, 1.0, 5.0), 6, 60, (0.72, 0.86, 1.0))
light("sea", (0.5, -4.5, 1.6), 4, 45, (0.35, 0.72, 0.78))
scene.world = bpy.data.worlds.new("world")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.42, 0.50, 1)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.35

eye = bpy.data.cameras.new("eye")
eye.type, eye.ortho_scale = "ORTHO", FRAME
camera = bpy.data.objects.new("eye", eye)
camera.location = (0, 0, 6)
scene.collection.objects.link(camera)
scene.camera = camera
scene.render.engine = "CYCLES"
scene.cycles.samples, scene.cycles.use_denoising = 64, True
scene.render.resolution_x = scene.render.resolution_y = SIZE
scene.render.film_transparent = True
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.12
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
