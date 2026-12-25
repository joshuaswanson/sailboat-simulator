"""Builds la-vie-en-rose.blend. Run: blender -b --factory-startup --python build.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
from lib import *
import hardware
import hull_deck as hull
import rig

HERE = Path(__file__).parent.resolve()
FLOAT = 1.5 * INCH

def boat():
    build_materials()
    use_collection("Hull")
    hull.build_hull(); hull.build_bulwark(); hull.build_rubrail(); hull.build_hull_openings(); hull.build_lettering(); hull.build_deck()
    roof = hull.build_cabin()
    hull.build_cockpit()
    use_collection("Hardware")
    hardware.build(roof)
    rig.build(roof)
    rig.build_sails()

def sky(scene):
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    tex = nt.nodes.new("ShaderNodeTexSky")
    tex.sun_elevation, tex.sun_rotation = radians(34), radians(200)
    tex.sun_intensity, tex.sun_size = 0.85, radians(0.9)
    tex.aerosol_density, tex.ozone_density = 1.0, 1.6
    nt.links.new(tex.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.082

def water_material():
    m = bpy.data.materials.new("water")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.006, 0.030, 0.034, 1)
    b.inputs["Roughness"].default_value = 0.06
    b.inputs["IOR"].default_value = 1.333
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    previous = None
    for scale, strength, stretch in ((0.7, 0.05, 2.2), (2.6, 0.022, 1.8), (9.0, 0.006, 1.4)):
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (scale, scale * stretch, scale)
        mapping.inputs["Rotation"].default_value = (0, 0, 0.5 + 0.3 * scale)
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Detail"].default_value = 3
        noise.inputs["Distortion"].default_value = 0.6
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 1
        bump.inputs["Distance"].default_value = strength
        nt.links.new(geo.outputs["Position"], mapping.inputs["Vector"])
        nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        if previous:
            nt.links.new(previous.outputs["Normal"], bump.inputs["Normal"])
        previous = bump
    nt.links.new(previous.outputs["Normal"], b.inputs["Normal"])
    return m

def water():
    c = use_collection("Water")
    me = bpy.data.meshes.new("Water")
    r = 4000
    me.from_pydata([(-r, -r, FLOAT), (r, -r, FLOAT), (r, r, FLOAT), (-r, r, FLOAT)], [], [(0, 1, 2, 3)])
    me.materials.append(water_material())
    c.objects.link(bpy.data.objects.new("Water", me))

CAMERAS = {
    "quarter": ((-7.5, -13.5, 2.3), (6.0, 0, 2.0), 42),
    "bow": ((20.5, -9.5, 1.9), (7.4, 0, 2.0), 42),
    "profile": ((6.0, -40, 3.0), (6.0, 0, 8.0), 62),
    "cockpit": ((-1.6, -2.9, 3.1), (3.9, 0.1, 1.25), 30),
    "helm": ((1.15, -0.9, 2.15), (3.6, 0.1, 1.3), 24),
    "deck": ((13.2, 4.2, 4.0), (6.6, 0, 1.3), 34),
    "foredeck": ((8.6, -2.9, 3.1), (11.6, 0.2, 1.5), 32),
    "stern_detail": ((-3.0, -4.6, 1.6), (1.7, 0, 1.2), 50),
    "sailing": ((19.5, -23.0, 2.2), (5.5, 0.0, 7.0), 36),
    "underbody": ((-6.5, -12.5, -1.0), (5.6, 0, 0.1), 42),
}

def cameras(scene):
    c = use_collection("Cameras")
    for name, (at, to, lens) in CAMERAS.items():
        data = bpy.data.cameras.new(name)
        data.lens, data.clip_end = lens, 9000
        ob = bpy.data.objects.new(name, data)
        ob.location = at
        ob.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        c.objects.link(ob)
    scene.camera = bpy.data.objects["quarter"]

def settings(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 256
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 2400, 1500
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"

if __name__ == "__main__":
    scene = bpy.context.scene
    boat(); sky(scene); water(); cameras(scene); settings(scene)
    bpy.data.collections["Sails set"].hide_render = True
    bpy.data.collections["Sails set"].hide_viewport = True
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "la-vie-en-rose.blend"), compress=True)
