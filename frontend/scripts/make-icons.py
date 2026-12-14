# Иконки PWA из той же фигуры, что favicon.svg: бирюзовый квадрат и три точки (три раздела).
# Запуск: ~/.venvs/office/bin/python scripts/make-icons.py
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
BG, FG = (6, 82, 92), (247, 249, 248)

def icon(size, rounded=True, scale=1.0):
    s = size * 4  # рисуем крупно и уменьшаем — сглаженные края
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s * 16 // 64, fill=BG)
    else:
        d.rectangle([0, 0, s, s], fill=BG)
    u = s / 64 * scale
    c = s / 2
    for cx, cy in [(32, 21), (20.5, 41), (43.5, 41)]:
        x, y, r = c + (cx - 32) * u, c + (cy - 32) * u, 7.5 * u
        d.ellipse([x - r, y - r, x + r, y + r], fill=FG)
    return img.resize((size, size), Image.LANCZOS)

icon(192).save(OUT / "icon-192.png")
icon(512).save(OUT / "icon-512.png")
icon(512, rounded=False, scale=0.8).save(OUT / "icon-maskable-512.png")  # безопасная зона маски
icon(180, rounded=False).save(OUT / "apple-touch-icon.png")
print("иконки:", *sorted(p.name for p in OUT.iterdir()))
