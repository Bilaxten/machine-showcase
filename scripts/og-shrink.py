"""Shrinks public/og.png (written by `npm run og`) to a 256-colour PNG, about 70 kB: link previews (WhatsApp) skip images over ~300 kB.
   python scripts/og-shrink.py   (needs Pillow)"""
import os
from PIL import Image

path = os.path.join(os.path.dirname(__file__), '..', 'public', 'og.png')
Image.open(path).convert('RGB').quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG).save(path, optimize=True)
print(f'{path}: {os.path.getsize(path) // 1024} kB')
