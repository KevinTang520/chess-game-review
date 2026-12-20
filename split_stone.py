"""Run python split_stone.py after replacing either 1x6 stone sprite sheet."""
from pathlib import Path

from PIL import Image, ImageFilter

PIECES = Path(__file__).resolve().parent / "static" / "pieces"


def split_sheet(color: str) -> None:
    output = PIECES / "stone"
    output.mkdir(exist_ok=True)
    with Image.open(PIECES / f"{color}_pieces_sheet.png") as source:
        sheet = source.convert("RGBA")

    for index, code in enumerate("KQRBNP"):
        left = round(index * sheet.width / 6)
        right = round((index + 1) * sheet.width / 6)
        cell = sheet.crop((left, 0, right, sheet.height))
        # Ignore isolated alpha specks when measuring, preserving the original edges.
        alpha = cell.getchannel("A").filter(ImageFilter.MedianFilter(5))
        bounds = alpha.point(lambda value: 255 if value >= 64 else 0).getbbox()
        if not bounds:
            raise ValueError(f"Empty sprite: {color} {code}")
        x0, y0, x1, y1 = bounds
        piece = cell.crop((x0 - 2, y0 - 2, x1 + 2, y1 + 2))
        size = max(piece.size)
        canvas = Image.new("RGBA", (size, size))
        canvas.paste(piece, ((size - piece.width) // 2, (size - piece.height) // 2))
        canvas.save(output / f"{color[0]}{code}.png")


if __name__ == "__main__":
    split_sheet("white")
    split_sheet("black")
