"""Run from Blender's Text Editor, or pass to Blender with --python."""
import json
import math
import os
from pathlib import Path
import struct
import tempfile

import bpy


def export_scene(destination):
    scene = bpy.context.scene
    camera = scene.camera
    if camera is None or camera.data.type != "PERSP":
        raise ValueError("Set an active perspective camera before exporting.")

    render = scene.render
    width = render.resolution_x * render.pixel_aspect_x
    height = render.resolution_y * render.pixel_aspect_y
    frame = camera.data.view_frame(scene=scene)
    x = [corner.x / -corner.z for corner in frame]
    y = [corner.y / -corner.z for corner in frame]
    vertical_fov = 2 * math.atan((max(y) - min(y)) / 2)
    shift_x = (max(x) + min(x)) / (max(x) - min(x))
    shift_y = (max(y) + min(y)) / (max(y) - min(y))

    old_frame, old_subframe = scene.frame_current, scene.frame_subframe
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        path = Path(temp) / "scene.glb"
        try:
            scene.frame_set(scene.frame_start)
            status = bpy.ops.export_scene.gltf(
                filepath=str(path),
                export_format="GLB",
                use_active_scene=True,
                use_renderable=True,
                export_cameras=True,
                export_yup=True,
                export_extras=True,
                export_lights=True,
                export_import_convert_lighting_mode="RAW",
                export_apply=True,
                export_animations=True,
                export_animation_mode="SCENE",
                export_frame_range=True,
                export_force_sampling=True,
                export_anim_slide_to_zero=True,
                export_extra_animations=False,
            )
            if "FINISHED" not in status:
                raise RuntimeError(f"GLB export failed: {status}")
        finally:
            scene.frame_set(old_frame, subframe=old_subframe)

        data = path.read_bytes()
        json_size, = struct.unpack_from("<I", data, 12)
        document = json.loads(data[20:20 + json_size])
        node = next(n for n in document["nodes"] if n.get("name") == camera.name and "camera" in n)
        perspective = document["cameras"][node["camera"]]["perspective"]
        perspective.update(yfov=vertical_fov, aspectRatio=width / height)
        node.setdefault("extras", {}).update(
            viewerActiveCamera=True,
            viewerLensShift=[shift_x, shift_y],
            viewerFrameRate=render.fps / render.fps_base,
        )
        payload = json.dumps(document, separators=(",", ":")).encode()
        payload += b" " * (-len(payload) % 4)
        binary_chunks = data[20 + json_size:]
        header = struct.pack("<4sIIII", b"glTF", 2, 20 + len(payload) + len(binary_chunks),
                             len(payload), 0x4E4F534A)
        path.write_bytes(header + payload + binary_chunks)
        os.replace(path, destination)


def export_destination():
    script = Path(__file__)
    if script.is_file():
        return script.resolve().with_name("scene.glb")

    space = bpy.context.space_data
    if space and space.type == "TEXT_EDITOR" and space.text and space.text.filepath:
        script = Path(bpy.path.abspath(space.text.filepath))
        if script.is_file():
            return script.resolve().with_name("scene.glb")

    # Blender gives internal text blocks synthetic paths such as Box3.blend/Export.
    if bpy.data.filepath:
        viewer_dir = Path(bpy.data.filepath).resolve().parent / "viewer"
        if viewer_dir.is_dir():
            return viewer_dir / "scene.glb"

    raise RuntimeError(
        "Open viewer/export_scene.py as a file in Blender's Text Editor, "
        "or save the .blend beside the viewer folder before running pasted code."
    )


if __name__ == "__main__":
    destination = export_destination()
    export_scene(destination)
    print(f"Exported {destination}")
