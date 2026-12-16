from pathlib import Path
import re
from PIL import Image, ImageDraw, ImageFont, ImageFilter

root = Path("android/app/src/main")
manifest = root / "AndroidManifest.xml"

if not manifest.exists():
    raise SystemExit("ERROR: AndroidManifest.xml not found")

# 1. Landscape orientation
s = manifest.read_text()
def landscape(m):
    tag = m.group(0)
    if "android:screenOrientation" not in tag:
        tag = tag[:-1] + ' android:screenOrientation="sensorLandscape">'
    if "android:hardwareAccelerated" not in tag:
        tag = tag[:-1] + ' android:hardwareAccelerated="true">'
    return tag

s, count = re.subn(r"<activity\b[^>]*>", landscape, s, count=1)
if count != 1:
    raise SystemExit("ERROR: Main activity not found")
manifest.write_text(s)

# 2. Native immersive fullscreen
java_files = list(root.rglob("MainActivity.java"))
if not java_files:
    raise SystemExit("ERROR: MainActivity.java not found")

java = java_files[0]
s = java.read_text()

if "applyImmersiveMode()" not in s:
    method = """
    private void applyImmersiveMode() {
        getWindow().getDecorView().setSystemUiVisibility(
            android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
            | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersiveMode();
    }
"""
    pos = s.rfind("}")
    if pos < 0:
        raise SystemExit("ERROR: Invalid MainActivity.java")
    s = s[:pos] + method + s[pos:]
    java.write_text(s)

# 3. Generate Shadow Realm launcher icon
def font(size):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"
    ]
    for f in candidates:
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()

def make_icon(size, transparent=False):
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    if not transparent:
        pix = im.load()
        for y in range(size):
            for x in range(size):
                t = (x + y) / (2 * size)
                pix[x, y] = (
                    int(9 + 19*t),
                    int(9 + 5*t),
                    int(29 + 48*t),
                    255
                )

        glow = Image.new("RGBA", im.size, (0,0,0,0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse((size*.18,size*.18,size*.82,size*.82),
                   fill=(174,55,255,100))
        glow = glow.filter(ImageFilter.GaussianBlur(size*.12))
        im = Image.alpha_composite(im, glow)
        d = ImageDraw.Draw(im)

        margin = size*.12
        d.rounded_rectangle(
            (margin, margin, size-margin, size-margin),
            radius=size*.20, outline=(255,105,190,210),
            width=max(2,size//55)
        )

    # Angular Shadow Realm emblem
    cx = size/2
    cy = size/2
    r = size*.30
    points = [
        (cx,cy-r), (cx+r*.78,cy-r*.25),
        (cx+r*.48,cy+r*.90), (cx,cy+r*.55),
        (cx-r*.48,cy+r*.90), (cx-r*.78,cy-r*.25)
    ]
    d.polygon(points, fill=(15,13,42,255),
              outline=(255,100,190,255))
    d.line(points + [points[0]], fill=(110,190,255,255),
           width=max(2,size//45), joint="curve")

    f = font(int(size*.27))
    box = d.textbbox((0,0), "SR", font=f)
    tw, th = box[2]-box[0], box[3]-box[1]
    d.text((cx-tw/2, cy-th/2-box[1]), "SR",
           font=f, fill=(255,255,255,255),
           stroke_width=max(1,size//100),
           stroke_fill=(185,75,255,255))
    return im

res = root / "res"
sizes = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192
}

for folder, size in sizes.items():
    dest = res / folder
    dest.mkdir(parents=True, exist_ok=True)
    icon = make_icon(size)
    icon.save(dest / "ic_launcher.png")
    icon.save(dest / "ic_launcher_round.png")

drawable = res / "drawable-nodpi"
drawable.mkdir(parents=True, exist_ok=True)
make_icon(432, True).save(drawable / "ic_launcher_foreground.png")

values = res / "values"
values.mkdir(parents=True, exist_ok=True)
(values / "ic_launcher_background.xml").write_text(
    '<resources><color name="ic_launcher_background">#09091D</color></resources>'
)

adaptive = res / "mipmap-anydpi-v26"
adaptive.mkdir(parents=True, exist_ok=True)
xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>
"""
(adaptive / "ic_launcher.xml").write_text(xml)
(adaptive / "ic_launcher_round.xml").write_text(xml)

# Ensure Android uses the custom icon
s = manifest.read_text()
app = re.search(r"<application\b[^>]*>", s)
if app:
    tag = app.group(0)
    if "android:icon=" not in tag:
        tag = tag[:-1] + ' android:icon="@mipmap/ic_launcher">'
    if "android:roundIcon=" not in tag:
        tag = tag[:-1] + ' android:roundIcon="@mipmap/ic_launcher_round">'
    s = s[:app.start()] + tag + s[app.end():]
    manifest.write_text(s)

print("Android landscape + immersive fullscreen + custom icon configured.")
print("MainActivity:", java)
