"""
Builds the share card's looks as 33-point 3D LUTs (.cube, the format DaVinci Resolve reads and writes).

Pipeline per lattice point (input is display-referred sRGB / Rec.709 gamma, like a phone video or photo):
  sRGB decode (IEC 61966-2-1) -> linear light -> look -> OKLab edits -> gamut-map back into sRGB -> sRGB encode.
Saturation and hue moves are made in OKLab, a perceptual space, so they do not shift lightness or hue the way
"multiply the channels" grading does; out-of-gamut colours are brought back by lowering chroma at constant
lightness and hue instead of clipping each channel (which would twist hues).

Run: python3 scripts/make_luts.py   (writes public/luts/*.cube)
"""
import os
import numpy as np

N = 33
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'luts')


def srgb_to_lin(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
               [0.2119034982, 0.6806995451, 0.1073969566],
               [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
               [1.9779984951, -2.4285922050, 0.4505937099],
               [0.0259040371, 0.7827717662, -0.8086757660]])


def lin_to_oklab(rgb):
    lms = rgb @ M1.T
    return np.cbrt(lms) @ M2.T


def oklab_to_lin(lab):
    lms = lab @ np.linalg.inv(M2).T
    return (lms ** 3) @ np.linalg.inv(M1).T


def gamut_map(lab):
    """Lower chroma (keep L and hue) until the colour fits in linear sRGB [0, 1]."""
    lab = lab.copy()
    L = np.clip(lab[..., 0], 0, 1)
    lab[..., 0] = L
    lo = np.zeros(L.shape)
    hi = np.ones(L.shape)
    ok = np.all((oklab_to_lin(lab) >= -1e-6) & (oklab_to_lin(lab) <= 1 + 1e-6), axis=-1)
    for _ in range(24):
        mid = (lo + hi) / 2
        t = lab.copy()
        t[..., 1:] *= mid[..., None]
        rgb = oklab_to_lin(t)
        fits = np.all((rgb >= -1e-6) & (rgb <= 1 + 1e-6), axis=-1)
        lo = np.where(fits, mid, lo)
        hi = np.where(fits, hi, mid)
    k = np.where(ok, 1.0, lo)
    lab[..., 1:] *= k[..., None]
    return np.clip(oklab_to_lin(lab), 0, 1)


def sigmoid_contrast(L, amount, pivot=0.5):
    """Filmic S-curve on OKLab lightness: steeper mids, soft toe and shoulder; 0 and 1 stay put."""
    if amount == 0:
        return L
    f = lambda x: 1 / (1 + np.exp(-amount * (x - pivot)))
    return (f(L) - f(0)) / (f(1) - f(0))


def chroma_hue(lab):
    C = np.hypot(lab[..., 1], lab[..., 2])
    h = np.arctan2(lab[..., 2], lab[..., 1])
    return C, h


def from_ch(L, C, h):
    return np.stack([L, C * np.cos(h), C * np.sin(h)], axis=-1)


def hue_dist(h, centre):
    return np.angle(np.exp(1j * (h - centre)))


# ---------- looks (lin = linear-light RGB in, linear-light RGB out) ----------

def low_light(lin):
    # one stop under (half the light), then a gentle shoulder so highlights don't go grey
    x = lin * 0.5
    lab = lin_to_oklab(x)
    L = lab[..., 0]
    lab[..., 0] = sigmoid_contrast(L, 1.5, 0.45)
    lab[..., 1:] *= 0.92
    return gamut_map(lab)


def vivid(lin):
    # music-video punch: strong chroma (more on low-chroma colours, like a vibrance control),
    # a filmic contrast curve, cool shadows and warm highlights (split tone)
    lab = lin_to_oklab(lin)
    L, C, h = lab[..., 0], *chroma_hue(lab)
    # contrast mostly on muted colours: pushing the lightness of an already-pure colour would force
    # the gamut map to take chroma away, which is the opposite of vivid
    w = np.clip(1 - C / 0.22, 0, 1)
    L2 = L + (sigmoid_contrast(L, 4.2, 0.5) - L) * w
    C2 = C * (1.0 + 0.75 * np.exp(-C / 0.12)) * 1.25
    lab = from_ch(L2, C2, h)
    lab[..., 1] += -0.012 * (1 - L2) ** 2 + 0.006 * L2 ** 2
    lab[..., 2] += -0.020 * (1 - L2) ** 2 + 0.018 * L2 ** 2
    return gamut_map(lab)


def pastel(lin):
    # soft and airy: lifted blacks, rolled-off contrast, low chroma pushed a touch pink/peach
    lab = lin_to_oklab(lin)
    L, C, h = lab[..., 0], *chroma_hue(lab)
    L2 = 0.42 + 0.56 * sigmoid_contrast(L, -0.0, 0.5) ** 0.85
    C2 = np.minimum(C * 0.55, 0.09)
    lab = from_ch(L2, C2, h)
    lab[..., 1] += 0.014
    lab[..., 2] += 0.008
    return gamut_map(lab)


def storybook(lin):
    # warm, flat, candy-coloured film look: lifted, slightly flat blacks; reds and pinks to coral;
    # blues pulled to teal; everything nudged toward mustard/peach; skin and yellows richer
    lab = lin_to_oklab(lin)
    L, C, h = lab[..., 0], *chroma_hue(lab)
    L2 = 0.07 + 0.90 * sigmoid_contrast(L, 2.0, 0.5)
    blue = np.exp(-(hue_dist(h, np.deg2rad(255)) / 0.55) ** 2)
    magenta = np.exp(-(hue_dist(h, np.deg2rad(330)) / 0.45) ** 2)
    h2 = h - np.deg2rad(45) * blue + np.deg2rad(28) * magenta
    warm = np.exp(-(hue_dist(h, np.deg2rad(75)) / 0.6) ** 2)
    C2 = C * (1.05 + 0.20 * warm - 0.25 * blue)
    lab = from_ch(L2, C2, h2)
    lab[..., 1] += 0.010
    lab[..., 2] += 0.030
    return gamut_map(lab)


def write_cube(name, title, fn):
    g = np.linspace(0, 1, N)
    # .cube order: red changes fastest, then green, then blue
    b, gg, r = np.meshgrid(g, g, g, indexing='ij')
    rgb = np.stack([r, gg, b], axis=-1).reshape(-1, 3)
    out = lin_to_srgb(fn(srgb_to_lin(rgb)))
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{name}.cube'), 'w') as f:
        f.write(f'TITLE "{title}"\n# seouk26 share card look. sRGB/Rec.709 gamma in and out. Made by scripts/make_luts.py\n')
        f.write(f'LUT_3D_SIZE {N}\nDOMAIN_MIN 0.0 0.0 0.0\nDOMAIN_MAX 1.0 1.0 1.0\n')
        for row in out:
            f.write(f'{row[0]:.6f} {row[1]:.6f} {row[2]:.6f}\n')


def thumbs():
    """120 px previews of each look on one of the card's scenes, for the look picker."""
    from PIL import Image
    src = Image.open(os.path.join(OUT, '..', 'share', 'neon-valley.jpg')).convert('RGB')
    w, h = src.size
    side = min(w, h)
    src = src.crop(((w - side) // 2, int(h * 0.12), (w - side) // 2 + side, int(h * 0.12) + side)).resize((120, 120), Image.LANCZOS)
    x = np.asarray(src, float) / 255
    src.save(os.path.join(OUT, 'none.jpg'), quality=82)
    for name, fn in LOOKS.items():
        out = lin_to_srgb(fn(srgb_to_lin(x.reshape(-1, 3)))).reshape(x.shape)
        Image.fromarray(np.uint8(np.clip(out * 255 + 0.5, 0, 255))).save(os.path.join(OUT, f'{name}.jpg'), quality=82)


LOOKS = {'lowlight': low_light, 'vivid': vivid, 'pastel': pastel, 'storybook': storybook}

if __name__ == '__main__':
    write_cube('lowlight', 'seouk26 Low light', low_light)
    write_cube('vivid', 'seouk26 Vivid', vivid)
    write_cube('pastel', 'seouk26 Pastel', pastel)
    write_cube('storybook', 'seouk26 Storybook', storybook)
    thumbs()
    print('wrote', sorted(os.listdir(OUT)))
