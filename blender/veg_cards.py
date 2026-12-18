"""Generic curved, V-folded alpha-card leaves driven by atlas-cell metadata (used by veg_plants.py / veg_trees.py).

cell meta: { 'u_center', 'u_per_m' (uv per real lateral metre at length L), 'u_half' (uv half width of the cell),
             'v_base', 'v_tip', 'L' (leaf length drawn in the cell, m), 'envelope' (half widths, m, at 25 s-bins) }
"""
import math

import numpy as np

from veg_common import MB, lerp, normalize, rot_axis

UP = np.array([0.0, 1.0, 0.0])


def curve(A, az, elev0, droop, length, power=1.6, side_curl=0.0, ns=32):
    s = np.linspace(0, 1, ns)
    elev = elev0 - droop * s ** power
    azs = az + side_curl * s ** 2
    d = np.stack([np.cos(elev) * np.sin(azs), np.sin(elev), np.cos(elev) * np.cos(azs)], 1)
    pts = np.zeros((ns, 3))
    pts[0] = A
    for i in range(1, ns):
        pts[i] = pts[i - 1] + 0.5 * (d[i] + d[i - 1]) * length / (ns - 1)
    return s, pts


def resample(s_src, pts, s_new):
    return np.stack([np.interp(s_new, s_src, pts[:, k]) for k in range(3)], 1)


def frame(pts, roll):
    T = normalize(np.gradient(pts, axis=0))
    lat = np.cross(T, UP)
    bad = np.linalg.norm(lat, axis=1) < 1e-4
    lat[bad] = (1, 0, 0)
    lat = normalize(lat)
    nrm = normalize(np.cross(lat, T))
    L2, N2 = [], []
    for i in range(len(pts)):
        R = rot_axis(T[i], roll[i])
        L2.append(R @ lat[i]); N2.append(R @ nrm[i])
    return T, np.array(L2), np.array(N2)


def leaf_card(mb, c, A, az, elev0, droop, length, fold0=0.2, fold1=0.4, edge_droop=0.2, phase=0.0, sway0=0.0,
              sway1=1.0, nrow=10, ncol=5, roll0=0.0, twist=0.0, power=1.6, s_from=0.0, flutter=1.0,
              width_scale=1.0, side_curl=0.0, pts_override=None, normal_up=0.0):
    """Adds one card to mb. Returns the rachis/midrib points at the card rows."""
    sc = length / c['L']
    if pts_override is not None:
        s_src, pts_src = pts_override
    else:
        s_src, pts_src = curve(A, az, elev0, droop, length, power, side_curl)
    srow = s_from + (1 - s_from) * (np.linspace(0, 1, nrow) ** 0.9)
    P0 = resample(s_src, pts_src, srow)
    roll = roll0 + twist * (srow - s_from) ** 1.5
    T, lat, nrm = frame(P0, roll)
    env_s = np.linspace(0, 1, len(c['envelope']))
    env = np.array(c['envelope'])
    W = np.array([env[(env_s >= a - 0.045) & (env_s <= a + 0.045)].max() for a in srow]) * sc * 1.03 + 0.01 * sc
    W *= width_scale
    W = np.minimum(W, c['u_half'] / (c['u_per_m'] / sc / width_scale))
    W = np.maximum(W, 0.004)
    xs = np.linspace(-1, 1, ncol)
    fold = lerp(fold0, fold1, (srow - s_from) / max(1 - s_from, 1e-6))
    P = np.zeros((nrow, ncol, 3)); UV = np.zeros((nrow, ncol, 2)); C = np.zeros((nrow, ncol, 4))
    for i in range(nrow):
        for j, x in enumerate(xs):
            ax = abs(x)
            inner, outer = min(ax, 0.5), max(ax - 0.5, 0)
            a1 = fold[i]
            a2 = fold[i] + edge_droop
            dl = inner * math.cos(a1) + outer * math.cos(a2)
            dz = inner * math.sin(a1) + outer * math.sin(a2)
            P[i, j] = P0[i] + lat[i] * (np.sign(x) * dl * W[i]) - nrm[i] * (dz * W[i])
            UV[i, j] = (c['u_center'] + x * W[i] * c['u_per_m'] / sc / width_scale,
                        c['v_base'] + srow[i] * (c['v_tip'] - c['v_base']))
            sw = sway0 + (sway1 - sway0) * min(1.0, srow[i]) ** 1.3
            fl = min(1.0, flutter * (ax ** 0.8 * (0.35 + 0.65 * srow[i]) + 0.2 * srow[i] ** 2))
            C[i, j] = (sw, fl, phase, 1.0)
    tmp = MB(); tmp.grid(P, UV, C)
    Ng = tmp.N[0].reshape(nrow, ncol, 3)
    N = normalize(Ng * 0.75 + nrm[:, None, :] * 0.35 + UP * normal_up)
    mb.grid(P, UV, C, N)
    return P0, W
