import functools
import http.server
import socketserver
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / "artifacts"
OG_OUT = ROOT / "public" / "images" / "og-preview.png"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def analyze_canvas_colors(page):
    return page.evaluate(
        """() => {
          const canvas = document.getElementById('gl');
          if (!canvas) return { error: 'no-canvas' };
          const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
          if (!gl) return { error: 'no-webgl' };
          const w = canvas.width;
          const h = canvas.height;
          const pixels = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let nonBlack = 0;
          let crimson = 0;
          let lavender = 0;
          let green = 0;
          let orange = 0;
          const step = 4;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              const i = (y * w + x) * 4;
              const r = pixels[i];
              const g = pixels[i + 1];
              const b = pixels[i + 2];
              if (r + g + b > 24) nonBlack++;
              if (r > 120 && r > g * 1.65 && r > b * 1.2) crimson++;
              if (r > 125 && b > 135) lavender++;
              if (g > 70 && g > r * 1.15 && g > b * 1.2) green++;
              if (r > 155 && g > 65 && b < 75) orange++;
            }
          }
          return { w, h, nonBlack, crimson, lavender, green, orange };
        }"""
    )


def verify_box(page, selector):
    return page.evaluate(
        """(sel) => {
          const el = document.querySelector(sel);
          if (!el) return { found: false };
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return {
            found: true,
            hidden: el.hidden,
            text: el.textContent.trim(),
            opacity: parseFloat(style.opacity || '1'),
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            vw: window.innerWidth,
            vh: window.innerHeight,
            insideViewport:
              rect.width > 0 &&
              rect.height > 0 &&
              rect.left >= 0 &&
              rect.right <= window.innerWidth &&
              rect.top >= 0 &&
              rect.bottom <= window.innerHeight
          };
        }""",
        selector,
    )


def launch_browser(p):
    args = [
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
    ]
    try:
        return p.chromium.launch(headless=True, channel="msedge", args=args)
    except Exception as exc:
        print(f"Edge launch failed ({exc}), trying bundled Chromium...")
        return p.chromium.launch(headless=True, args=args)


def attach_error_listeners(page, errors):
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on(
        "console",
        lambda m: errors.append(f"console.{m.type}: {m.text}")
        if m.type == "error" and "ERR_CONNECTION_CLOSED" not in m.text
        else None,
    )


def main():
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    OG_OUT.parent.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server()
    base_url = f"http://127.0.0.1:{port}/index.html"

    try:
        with sync_playwright() as p:
            browser = launch_browser(p)

            # 1. Mobile 390x844 full user journey (Intro -> Bloom -> Trail -> Note Modal)
            mobile_ctx = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
            )
            m_page = mobile_ctx.new_page()
            m_errors = []
            attach_error_listeners(m_page, m_errors)

            m_page.goto(base_url, wait_until="domcontentloaded")
            m_page.wait_for_timeout(900)

            intro_box = verify_box(m_page, "#intro-overlay")
            print("MOBILE_INTRO_BOX:", intro_box)
            assert intro_box.get("found") and intro_box.get("insideViewport") and intro_box.get("opacity") > 0.9
            m_page.screenshot(path=str(ARTIFACTS / "intro-mobile.png"))

            # Tap intro curtain to trigger bloom & felt-piano audio
            m_page.click("#intro-overlay")
            m_page.wait_for_timeout(3600)
            m_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            m_page.wait_for_timeout(180)

            bloom_ok = m_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.getBloomEnabled()")
            print("MOBILE_BLOOM_ENABLED:", bloom_ok)
            assert bloom_ok is True, "Expected Bloom FBO pipeline to be enabled"

            m_stats = analyze_canvas_colors(m_page)
            m_dedication = verify_box(m_page, ".dedication")
            m_audio = verify_box(m_page, "#audio-toggle")
            print("MOBILE_STATS:", m_stats)
            print("MOBILE_DEDICATION:", m_dedication)
            print("MOBILE_AUDIO_BTN:", m_audio)

            assert not m_errors, f"Mobile errors: {m_errors}"
            assert m_stats.get("nonBlack", 0) > 2500
            assert m_stats.get("crimson", 0) > 500
            assert m_stats.get("lavender", 0) > 400
            assert m_dedication.get("insideViewport") and m_dedication.get("opacity", 0) > 0.9
            assert m_audio.get("insideViewport") and m_audio.get("opacity", 0) > 0.4

            # Test touch drag stardust trail + audio mute toggle
            m_page.mouse.move(195, 360)
            m_page.mouse.down()
            m_page.mouse.move(260, 310, steps=8)
            m_page.mouse.up()
            m_page.wait_for_timeout(120)
            m_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            m_page.wait_for_timeout(120)
            m_page.screenshot(path=str(ARTIFACTS / "mobile-preview.png"))

            m_page.click("#audio-toggle")
            muted_state = m_page.evaluate("window.__lilyApp && window.__lilyApp.isAudioMuted()")
            assert muted_state is True
            m_page.click("#audio-toggle")
            assert m_page.evaluate("window.__lilyApp && window.__lilyApp.isAudioMuted()") is False

            # Open personal note sheet
            m_page.click("#open-note-btn")
            m_page.wait_for_timeout(600)
            note_box = verify_box(m_page, "#note-card")
            print("MOBILE_NOTE_BOX:", note_box)
            assert note_box.get("found") and note_box.get("insideViewport")
            m_page.screenshot(path=str(ARTIFACTS / "note-mobile.png"))

            # Close via Escape
            m_page.keyboard.press("Escape")
            m_page.wait_for_timeout(600)
            is_hidden = m_page.evaluate("document.getElementById('note-modal').hidden")
            assert is_hidden is True, "Note modal should hide after Escape"
            assert not m_errors, f"Mobile interaction errors: {m_errors}"
            mobile_ctx.close()

            # 2. Desktop 1440x900 verification
            d_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            d_page = d_ctx.new_page()
            d_errors = []
            attach_error_listeners(d_page, d_errors)

            d_page.goto(base_url, wait_until="domcontentloaded")
            d_page.wait_for_timeout(500)
            d_page.click("#intro-overlay")
            d_page.wait_for_timeout(3600)
            d_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            d_page.wait_for_timeout(160)

            d_bloom = d_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.getBloomEnabled()")
            d_stats = analyze_canvas_colors(d_page)
            d_ded = verify_box(d_page, ".dedication")
            print("DESKTOP_BLOOM_ENABLED:", d_bloom)
            print("DESKTOP_STATS:", d_stats)
            print("DESKTOP_DEDICATION:", d_ded)

            assert d_bloom is True
            assert not d_errors, f"Desktop errors: {d_errors}"
            assert d_stats.get("nonBlack", 0) > 4000
            assert d_stats.get("crimson", 0) > 600
            assert d_stats.get("lavender", 0) > 400
            assert d_stats.get("green", 0) > 120
            assert d_ded.get("insideViewport") and d_ded.get("opacity", 0) > 0.9

            d_page.screenshot(path=str(ARTIFACTS / "desktop-preview.png"))
            d_ctx.close()

            # 3. OG Share Card 1200x630 capture
            og_ctx = browser.new_context(viewport={"width": 1200, "height": 630})
            og_page = og_ctx.new_page()
            og_page.goto(base_url, wait_until="domcontentloaded")
            og_page.wait_for_timeout(300)
            og_page.click("#intro-overlay")
            og_page.wait_for_timeout(3500)
            og_page.evaluate(
                """() => {
                  const hint = document.getElementById('touch-hint');
                  const audio = document.getElementById('audio-toggle');
                  if (hint) hint.style.display = 'none';
                  if (audio) audio.style.display = 'none';
                  window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0);
                }"""
            )
            og_page.wait_for_timeout(160)
            og_page.screenshot(path=str(OG_OUT))
            og_ctx.close()

            # 4. Standalone lily.html smoke check
            st_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            st_page = st_ctx.new_page()
            st_errors = []
            attach_error_listeners(st_page, st_errors)
            st_page.goto(f"http://127.0.0.1:{port}/lily.html", wait_until="domcontentloaded")
            st_page.wait_for_timeout(400)
            st_page.click("#intro-overlay")
            st_page.wait_for_timeout(2000)
            st_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            st_page.wait_for_timeout(120)
            st_stats = analyze_canvas_colors(st_page)
            assert not st_errors, f"Standalone lily.html errors: {st_errors}"
            assert st_stats.get("nonBlack", 0) > 2000
            st_ctx.close()

            browser.close()
            print("ALL V2 VISUAL & INTERACTION CHECKS PASSED!")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
