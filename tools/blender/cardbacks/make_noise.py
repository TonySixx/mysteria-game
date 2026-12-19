"""Tileable noise texture for the animated card-back shaders (nebula, flame, energy flow).

Deterministic (fixed seeds). Output: src/assets/images/card-backs/shared/noise-256.webp, lossless RGBA,
each channel an independent periodic fractal noise (spectral synthesis, so it tiles perfectly):
  R, G  low-frequency warp fields (beta 3.2 / 3.0)
  B     mid-frequency clouds (beta 2.4)
  A     higher-frequency detail (beta 1.8)
Values are rank-equalised to an even 0..1 spread so shader thresholds behave the same in every channel.

Usage: python tools/blender/cardbacks/make_noise.py [--out <dir>]   (needs numpy + Pillow)
"""
import argparse
import os

import numpy as np
from PIL import Image

SIZE = 256


def spectral_noise(seed: int, beta: float, size: int = SIZE) -> np.ndarray:
    rng = np.random.default_rng(seed)
    white = rng.standard_normal((size, size))
    fx = np.fft.fftfreq(size)[:, None]
    fy = np.fft.fftfreq(size)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1.0
    amp = 1.0 / np.power(f, beta / 2.0)
    amp[0, 0] = 0.0
    field = np.real(np.fft.ifft2(np.fft.fft2(white) * amp))
    # rank equalisation -> uniform distribution in 0..1
    flat = field.ravel()
    ranks = np.empty_like(flat)
    ranks[np.argsort(flat)] = np.linspace(0.0, 1.0, flat.size)
    return ranks.reshape(size, size)


def main() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    default_out = os.path.normpath(os.path.join(here, '..', '..', '..', 'src', 'assets', 'images', 'card-backs', 'shared'))
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', default=default_out)
    args = parser.parse_args()
    channels = [
        spectral_noise(1101, 3.2),
        spectral_noise(2203, 3.0),
        spectral_noise(3307, 2.4),
        spectral_noise(4409, 1.8),
    ]
    rgba = np.stack([np.clip(np.round(c * 255.0), 0, 255).astype(np.uint8) for c in channels], axis=-1)
    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, 'noise-256.webp')
    Image.fromarray(rgba, 'RGBA').save(path, 'WEBP', lossless=True, quality=100, method=6, exact=True)
    print(path, os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    main()
