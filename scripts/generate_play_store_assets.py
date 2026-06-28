"""
One-off Play Store asset generator for F150//TUNE.

Generates:
  • assets/icon_raw.png       — square app icon, then resized to 512×512
  • assets/feature_raw.png    — feature graphic, then cropped to 1024×500

Run once:
    cd /app/backend && /root/.venv/bin/python ../scripts/generate_play_store_assets.py
"""
import asyncio
import base64
import os
from pathlib import Path
from dotenv import load_dotenv
from emergentintegrations.llm.chat import LlmChat, UserMessage
from PIL import Image

load_dotenv("/app/backend/.env")

OUT_DIR = Path("/app/play_store_assets")
OUT_DIR.mkdir(exist_ok=True)

MODEL = "gemini-3.1-flash-image-preview"
KEY   = os.getenv("EMERGENT_LLM_KEY")
assert KEY, "EMERGENT_LLM_KEY not set in /app/backend/.env"

ICON_PROMPT = (
    "App icon for a Ford F-150 OBD-II tune-management Android app called 'F150//TUNE'. "
    "Square 1:1 ratio. Pure deep-black background (#0A0A0A). "
    "Center: a clean, minimal, FRONT-FACING geometric Ford F-150 truck silhouette rendered "
    "in glowing cyan-teal neon line-art (#06B6D4) — chrome-line / wireframe aesthetic. "
    "Subtle technical grid lines and a single horizontal scan-line effect across the truck. "
    "NO text, NO letters, NO words anywhere. Bold readable shape at small sizes (tiny icon). "
    "High-contrast, modern, masculine, cyberpunk-industrial look. Single solid silhouette, "
    "no busy details. Flat colors, no gradients except a soft cyan glow halo. "
    "Style: digital instrument cluster meets minimalist app icon. "
    "Composition: truck centered, slight padding, NOT bleed-to-edge. "
)

FEATURE_PROMPT = (
    "Wide cinematic banner — 1024×500 hero graphic for the Google Play Store listing of "
    "'F150//TUNE', a Ford F-150 OBD-II tune-management app. "
    "Letterbox / panoramic 2:1 ratio. Pure deep-black background (#0A0A0A) with a subtle "
    "carbon-fiber dot grid texture. "
    "LEFT SIDE: bold typographic wordmark 'F150//TUNE' in a heavy condensed display font, white "
    "with a cyan-teal (#06B6D4) accent on the slashes. Beneath it: a single small mono-cap "
    "tagline 'TUNE · DIAGNOSE · LOG · REFINE' in muted gray. "
    "RIGHT SIDE: a side-profile Ford F-150 truck silhouette in cyan neon wireframe lines, "
    "with floating UI elements — a circular gauge showing '5800 RPM', a small bar graph, "
    "and a few glowing cyan data callouts (RPM, BOOST, AFR). Faint scan-line overlay. "
    "Industrial / cyberpunk / digital-instrument-cluster aesthetic. Sharp, modern, masculine. "
    "Strong horizontal composition — text and truck must NOT touch the edges (Play Store crops 20%)."
)


async def generate(prompt: str, session_id: str) -> bytes:
    chat = (
        LlmChat(api_key=KEY, session_id=session_id, system_message="You are a graphic designer.")
        .with_model("gemini", MODEL)
        .with_params(modalities=["image", "text"])
    )
    msg = UserMessage(text=prompt)
    text, images = await chat.send_message_multimodal_response(msg)
    if not images:
        raise RuntimeError(f"No image returned (text response: {text[:120] if text else 'none'})")
    return base64.b64decode(images[0]["data"])


def save_icon(raw_bytes: bytes):
    raw_path = OUT_DIR / "icon_raw.png"
    raw_path.write_bytes(raw_bytes)
    im = Image.open(raw_path).convert("RGB")
    # Center-square crop in case the model output isn't perfectly square
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top  = (h - side) // 2
    im = im.crop((left, top, left + side, top + side))
    im = im.resize((512, 512), Image.LANCZOS)
    out = OUT_DIR / "app_icon_512.png"
    im.save(out, "PNG")
    print(f"  ✓ {out}  ({out.stat().st_size // 1024} KB)")


def save_feature(raw_bytes: bytes):
    raw_path = OUT_DIR / "feature_raw.png"
    raw_path.write_bytes(raw_bytes)
    im = Image.open(raw_path).convert("RGB")
    # Force 1024×500 by center-cropping to 2.048:1 then resizing
    w, h = im.size
    target_ratio = 1024 / 500   # = 2.048
    cur_ratio = w / h
    if cur_ratio > target_ratio:
        # too wide → trim sides
        new_w = int(h * target_ratio)
        left = (w - new_w) // 2
        im = im.crop((left, 0, left + new_w, h))
    else:
        # too tall → trim top/bottom
        new_h = int(w / target_ratio)
        top = (h - new_h) // 2
        im = im.crop((0, top, w, top + new_h))
    im = im.resize((1024, 500), Image.LANCZOS)
    out = OUT_DIR / "feature_graphic_1024x500.png"
    im.save(out, "PNG")
    print(f"  ✓ {out}  ({out.stat().st_size // 1024} KB)")


async def main():
    print(f"Output dir: {OUT_DIR}")
    print("\n[1/2] Generating app icon …")
    icon_bytes = await generate(ICON_PROMPT, session_id="f150tune-icon")
    save_icon(icon_bytes)
    print("\n[2/2] Generating feature graphic …")
    feature_bytes = await generate(FEATURE_PROMPT, session_id="f150tune-feature")
    save_feature(feature_bytes)
    print("\nDone. Drop into Play Console → Store listing → Graphic assets.")


if __name__ == "__main__":
    asyncio.run(main())
