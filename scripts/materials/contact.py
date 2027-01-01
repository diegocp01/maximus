"""Bake local contact occlusion into one byte per vertex on a CUDA host."""
import ctypes as c
import gzip
import json
from pathlib import Path
import torch
from bake import check, compile_kernel

device = torch.cuda.get_device_properties(0)
nodes = torch.empty((2**22, 2), device="cuda", dtype=torch.int32)
driver = c.CDLL("libcuda.so.1")
module = c.c_void_p()
check(driver.cuModuleLoadData(c.byref(module), compile_kernel(device, "contact.cu")))
stream = c.c_void_p(torch.cuda.current_stream().cuda_stream)


def launch(name, blocks, *args):
    kernel = c.c_void_p()
    check(driver.cuModuleGetFunction(c.byref(kernel), module, name.encode()))
    values = [c.c_void_p(a.data_ptr()) if isinstance(a, torch.Tensor) else a for a in args]
    params = (c.c_void_p*len(values))(*(c.addressof(v) for v in values))
    check(driver.cuLaunchKernel(kernel, blocks, 1, 1, 128, 1, 1, 0, stream, params, None))


index = json.loads(Path("index.json").read_text())
out = Path("baked")
out.mkdir(exist_ok=True)
with gzip.open("mesh.gz", "rb") as data, (out/"visibility.bin").open("wb") as result:
    for part in index["shapes"]:
        nv, nf = part["vertices"], part["indices"]//3
        def unpack(n, dtype):
            buf = bytearray(data.read(12*n))
            return torch.frombuffer(buf, dtype=dtype).reshape(n, 3).cuda()
        pos = unpack(nv, torch.float32)
        faces = unpack(nf, torch.int32)
        scale = 61.5 / (pos.amax(0) - pos.amin(0)).max().item()
        pos = (pos-pos.amin(0))*scale+1
        a, b, d = pos[faces.long()].unbind(1)
        areas = torch.linalg.cross(b-a, d-a)
        normal = torch.zeros_like(pos)
        for ids in faces.unbind(1):
            normal.index_add_(0, ids, areas)
        normal = torch.nn.functional.normalize(normal)
        grid = torch.full((64**3,), -1, device="cuda", dtype=torch.int32)
        size = torch.zeros(1, device="cuda", dtype=torch.int32)
        values = torch.empty(nv, device="cuda")
        launch("index_faces", (nf+127)//128, c.c_int(nf), pos, faces, grid, nodes, size)
        assert size.item() < len(nodes)
        launch("gather", nv, pos, normal, faces, grid, nodes, c.c_float(scale*.145), c.c_float(scale*.0007), values)
        assert torch.isfinite(values).all()
        print(part["id"], nv, values.mean().item(), values.max().item(), flush=True)
        result.write((values.clamp(0, 1)*255).round().byte().cpu().numpy().tobytes())
(out/"shapes.json").write_text(json.dumps(index["shapes"]))
print(device.name, (out/"visibility.bin").stat().st_size, "vertices", flush=True)
