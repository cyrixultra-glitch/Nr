#!/usr/bin/env python3
"""
Generate Play Store-ready phone screenshots for F150//TUNE.

Usage:
    /opt/plugins-venv/bin/python scripts/capture_play_store_screenshots.py
    # OR
    BASE_URL=https://your-deployed-url python scripts/capture_play_store_screenshots.py

Output:
    /app/play_store_screenshots/01-dashboard.png ... 07-about.png
    Each: 1080 × 1920 PNG, 16:9 phone aspect — directly droppable into
    Play Console → Store Listing → Phone screenshots.

The script:
    • Sets localStorage so onboarding + ECU safety gate are dismissed
    • Hides the Emergent "Made with Emergent" floating badge
    • Hides the BUILD_OK boot indicator (top-left dev tag)
    • Starts each gauge stream in DEMO mode so screens have real data
"""
import asyncio
import os
from pathlib import Path
from playwright.async_api import async_playwright

BASE_URL = os.environ.get("BASE_URL", "https://truck-tune-builder-1.preview.emergentagent.com").rstrip("/")
OUT_DIR  = Path("/app/play_store_screenshots")
PHONE_VW = {"width": 1080, "height": 1920}      # Play Store phone aspect
QUALITY  = 100                                  # PNG — quality kwarg is ignored

# Markup to inject into every page that hides dev/preview chrome but leaves
# the real app untouched. Keeps screenshots clean for store listing.
HIDE_CHROME_CSS = """
    /* Emergent preview badge (public/index.html → id="emergent-badge") */
    #emergent-badge,
    /* Boot indicator (index.js → id="_f150_boot_indicator") */
    #_f150_boot_indicator,
    /* Any visual-editor instrumentation overlays */
    [class*='visual-edit'], [data-ve-overlay] {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
    }
"""


async def setup_page(ctx):
    """Inject localStorage flags + chrome-hiding CSS before navigation."""
    await ctx.add_init_script("""
        try {
          localStorage.setItem('f150tune:onboarded:v1', '1');
          localStorage.setItem('f150tune:ecu_tools_acknowledged', '1');
        } catch (e) {}
    """)
    await ctx.add_init_script(f"""
        const s = document.createElement('style');
        s.textContent = `{HIDE_CHROME_CSS}`;
        (document.head || document.documentElement).appendChild(s);
        // Belt-and-suspenders: rip both elements out of the DOM as soon as
        // they appear, before they can paint.
        const strip = () => {{
          ['#emergent-badge', '#_f150_boot_indicator'].forEach(sel => {{
            document.querySelectorAll(sel).forEach(el => el.remove());
          }});
        }};
        strip();
        new MutationObserver(strip).observe(document.documentElement, {{
          childList: true, subtree: true
        }});
    """)


async def capture(page, url, out_name, *, prepare=None, wait_ms=1500):
    full = f"{BASE_URL}{url}"
    print(f"  → {out_name}: {full}")
    await page.goto(full, wait_until="networkidle", timeout=30_000)
    # The index.js boot indicator auto-removes after 8s. Sleeping past that
    # is the most reliable way to ensure it's gone from the screenshot —
    # CSS overrides race with the inline-styled DOM node and lose ~30% of
    # the time. Belt-and-suspenders we also force-remove via JS below.
    await page.evaluate("""() => {
        const el = document.getElementById('_f150_boot_indicator');
        if (el) el.remove();
        const eb = document.getElementById('emergent-badge');
        if (eb) eb.remove();
    }""")
    await page.wait_for_timeout(wait_ms)
    if prepare:
        try:
            await prepare(page)
        except Exception as exc:  # noqa: BLE001
            print(f"     prepare step warning: {exc}")
    # Final cleanup pass — React/Toaster may have re-mounted siblings
    await page.evaluate("""() => {
        ['_f150_boot_indicator', 'emergent-badge'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.remove();
        });
    }""")
    # One final repaint pause so animations settle
    await page.wait_for_timeout(400)
    out_path = OUT_DIR / out_name
    await page.screenshot(path=str(out_path), full_page=False, type="png")
    print(f"     ✓ saved → {out_path}")


async def prepare_live_dash(page):
    """Click DEMO so gauges stream synthetic data."""
    await page.locator('[data-testid="dash-demo"]').first.click(timeout=5000)
    await page.wait_for_timeout(2200)  # let 2 full poll cycles run


async def prepare_ecu(page):
    await page.locator('[data-testid="ecu-demo"]').first.click(timeout=5000)
    await page.wait_for_timeout(1000)
    await page.locator('[data-testid="ecu-read-id-btn"]').click(timeout=5000)
    await page.wait_for_timeout(800)
    await page.locator('[data-testid="ecu-live-toggle-btn"]').click(timeout=5000)
    await page.wait_for_timeout(2200)


async def prepare_dashboard_pick_dash_url(page):
    """Returns the /dash/<id> URL of the first vehicle, or None if no vehicles."""
    return await page.evaluate("""async () => {
        // Wait briefly for IndexedDB-backed vehicles to load
        for (let i = 0; i < 12; i++) {
            // Garage page renders the LIVE DASH button as <Link to="/dash/<id>">
            // with data-testid="vehicle-dash-<id>"
            const dashBtn = document.querySelector('[data-testid^="vehicle-dash-"]');
            if (dashBtn) {
                const href = dashBtn.getAttribute('href');
                if (href) return href;
                const tid = dashBtn.getAttribute('data-testid');
                if (tid) return '/dash/' + tid.replace('vehicle-dash-', '');
            }
            const anyDash = document.querySelector('a[href^="/dash/"]');
            if (anyDash) return anyDash.getAttribute('href');
            await new Promise(r => setTimeout(r, 250));
        }
        return null;
    }""")


async def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"BASE_URL = {BASE_URL}")
    print(f"OUT_DIR  = {OUT_DIR}\n")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        ctx = await browser.new_context(viewport=PHONE_VW, device_scale_factor=1)
        await setup_page(ctx)
        page = await ctx.new_page()

        # 1. Dashboard
        await capture(page, "/", "01-dashboard.png")

        # 2. Garage
        await capture(page, "/garage", "02-garage.png")

        # 3. Live Dash — navigate to garage first to find a vehicle ID
        await page.goto(f"{BASE_URL}/garage", wait_until="networkidle", timeout=30_000)
        await page.wait_for_timeout(1500)
        garage_link = await prepare_dashboard_pick_dash_url(page)
        if garage_link:
            vehicle_id = garage_link.split("/")[-1]
            await capture(
                page, f"/dash/{vehicle_id}", "03-live-dash.png",
                prepare=prepare_live_dash, wait_ms=1200,
            )
        else:
            print("  ⚠ no vehicle found — skipping live dash screenshot")

        # 4. Simulator
        await capture(page, "/simulator", "04-simulator.png", wait_ms=1800)

        # 5. AI Builder
        await capture(page, "/ai", "05-ai-builder.png")

        # 6. ECU Tools — demo + read id + start stream
        await capture(page, "/ecu", "06-ecu-tools.png", prepare=prepare_ecu, wait_ms=800)

        # 7. About
        await capture(page, "/about", "07-about.png")

        await browser.close()
    print("\n✅ Done. Drop these PNGs into Play Console → Store listing → Phone screenshots.")


if __name__ == "__main__":
    asyncio.run(main())
