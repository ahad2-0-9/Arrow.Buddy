"""Shrink a binary STL into a compact indexed mesh for the cursor buddy.

Vertex clustering: snap vertices to a grid, merge duplicates, drop collapsed triangles.
Output (.bin, little-endian): uint32 vertexCount, uint32 indexCount, float32[3*v] positions, uint32[i] indices.
Positions are re-centred on the X/Y centre of the part, Z kept (0 = bottom), in millimetres.
usage: python -I shrink.py in.stl out.bin cell_mm
"""
import struct, sys
import numpy as np

src, dst, cell = sys.argv[1], sys.argv[2], float(sys.argv[3])
data = open(src, 'rb').read()
n = struct.unpack('<I', data[80:84])[0]
rec = np.frombuffer(data, dtype=np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), count=n, offset=84)
tri = rec['v'].reshape(-1, 3).astype(np.float64)                     # 3n x 3

# centre X/Y, keep Z
cx, cy = (tri[:, 0].min() + tri[:, 0].max()) / 2, (tri[:, 1].min() + tri[:, 1].max()) / 2
tri[:, 0] -= cx; tri[:, 1] -= cy

# cluster
keys = np.floor(tri / cell).astype(np.int64)
uniq, inv = np.unique(keys, axis=0, return_inverse=True)
inv = inv.reshape(-1)
# representative position = mean of the vertices in each cell
pos = np.zeros((len(uniq), 3)); cnt = np.zeros(len(uniq))
np.add.at(pos, inv, tri); np.add.at(cnt, inv, 1)
pos /= cnt[:, None]
idx = inv.reshape(-1, 3)
ok = (idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])
idx = idx[ok]
# drop duplicate triangles (same 3 vertices, any order)
srt = np.sort(idx, axis=1)
_, first = np.unique(srt, axis=0, return_index=True)
idx = idx[np.sort(first)]
# compact: only used vertices
used, remap = np.unique(idx.reshape(-1), return_inverse=True)
pos = pos[used].astype('<f4'); idx = remap.reshape(-1, 3).astype('<u4')

with open(dst, 'wb') as f:
    f.write(struct.pack('<II', len(pos), idx.size)); f.write(pos.tobytes()); f.write(idx.tobytes())
mn, mx = pos.min(0), pos.max(0)
print(f'{src.split(chr(92))[-1]}: {n} -> {len(idx)} triangles, {len(pos)} verts, '
      f'{(8 + pos.nbytes + idx.nbytes) / 1e6:.2f} MB, centre was ({cx:.1f},{cy:.1f}), '
      f'bounds {np.round(mn, 1).tolist()} .. {np.round(mx, 1).tolist()}')
