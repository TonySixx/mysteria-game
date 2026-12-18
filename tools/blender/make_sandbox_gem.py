"""Builds the tiny GLB used by the dev-only 3D sandbox (src/three/sandbox).

Run headless (no UI, factory settings, nothing touches your open Blender session):

    blender -b --factory-startup --python tools/blender/make_sandbox_gem.py -- src/assets/models/sandbox-gem.glb

It creates a faceted crystal (emissive, so the sandbox's bloom pass has something to catch)
on a hexagonal stone pedestal, and exports both as one binary glTF.
"""

import math
import sys

import bpy


def output_path() -> str:
    argv = sys.argv
    if "--" not in argv or argv.index("--") + 1 >= len(argv):
        raise SystemExit("usage: blender -b --factory-startup --python make_sandbox_gem.py -- <out.glb>")
    return argv[argv.index("--") + 1]


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials):
        for item in list(block):
            block.remove(item)


def principled(node_tree):
    return next(n for n in node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def make_material(name, base, roughness, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:  # Blender < 5 creates node-less materials; 5.x always has nodes
        mat.use_nodes = True
    mat.use_backface_culling = True  # closed meshes -> exported as single-sided
    bsdf = principled(mat.node_tree)
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build() -> None:
    reset_scene()

    # Pedestal: chunky hexagonal prism with a bevelled top.
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.55, depth=0.28, location=(0.0, 0.0, 0.14))
    pedestal = bpy.context.active_object
    pedestal.name = "Pedestal"
    bevel = pedestal.modifiers.new("Bevel", "BEVEL")
    bevel.width = 0.04
    bevel.segments = 1
    pedestal.data.materials.append(make_material("Stone", (0.33, 0.27, 0.22), roughness=0.85))

    # Crystal: an elongated low-poly octahedron, slightly twisted, flat shaded.
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.32, radius2=0.0, depth=0.7, location=(0.0, 0.0, 0.98))
    top = bpy.context.active_object
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.32, radius2=0.0, depth=0.42, location=(0.0, 0.0, 0.42))
    bottom = bpy.context.active_object
    bottom.rotation_euler = (math.pi, 0.0, 0.0)
    bpy.ops.object.select_all(action="DESELECT")
    top.select_set(True)
    bottom.select_set(True)
    bpy.context.view_layer.objects.active = top
    bpy.ops.object.join()
    crystal = bpy.context.active_object
    crystal.name = "Crystal"
    crystal.rotation_euler = (0.0, 0.0, math.radians(15))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.001)
    bpy.ops.object.mode_set(mode="OBJECT")
    crystal.data.materials.append(
        make_material(
            "Crystal",
            (0.2, 0.45, 1.0),
            roughness=0.2,
            metallic=0.1,
            emission=(0.25, 0.5, 1.0),
            emission_strength=1.6,
        )
    )


def export(path: str) -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
    )


if __name__ == "__main__":
    out = output_path()
    build()
    export(out)
    print(f"sandbox gem exported to {out}")
