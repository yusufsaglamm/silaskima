import functools
import http.server
import os
import socketserver
import threading
import time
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
              if (r + g + b > 28) nonBlack++;
              if (r > 120 && r > g * 1.8 && r > b * 1.3) crimson++;
              if (r > 130 && b > 140) lavender++;
              if (g > 75 && g > r * 1.15 && g > b * 1.2) green++;
              if (r > 160 && g > 70 && b < 70) orange++;
            }
          }
          return { w, h, nonBlack, crimson, lavender, green, orange };
        }"""
    )


def verify_dedication_box(page):
    return page.evaluate(
        """() => {
          const el = document.querySelector('.dedication-text');
          if (!el) return { found: false };
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const parentStyle = window.getComputedStyle(el.parentElement);
          return {
            found: true,
            text: el.textContent.trim(),
            opacity: parseFloat(parentStyle.opacity || '1'),
            fontSize: style.fontSize,
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            vw: window.innerWidth,
            vh: window.innerHeight,
            insideViewport:
              rect.left >= 0 &&
              rect.right <= window.innerWidth &&
              rect.top >= 0 &&
              rect.bottom <= window.innerHeight
          };
        }"""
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


def main():
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    OG_OUT.parent.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server()
    base_url = f"http://127.0.0.1:{port}/index.html"

    try:
        with sync_playwright() as p:
            browser = launch_browser(p)

            # 1. Desktop 1440x900 verification
            desktop_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = desktop_ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on(
                "console",
                lambda m: errors.append(f"console.{m.type}: {m.text}")
                if m.type == "error"
                else None,
            )

            page.goto(base_url, wait_until="domcontentloaded")
            page.wait_for_timeout(3600)
            # Snap deterministic hero pose after bloom completes
            page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            page.wait_for_timeout(120)

            d_stats = analyze_canvas_colors(page)
            d_text = verify_dedication_box(page)
            print("DESKTOP_STATS:", d_stats)
            print("DESKTOP_TEXT:", d_text)

            assert not errors, f"Desktop console/page errors: {errors}"
            assert d_stats.get("nonBlack", 0) > 4000, f"Canvas too empty: {d_stats}"
            assert d_stats.get("crimson", 0) > 600, f"Missing crimson petals: {d_stats}"
            assert d_stats.get("lavender", 0) > 400, f"Missing lavender whiskers: {d_stats}"
            assert d_stats.get("green", 0) > 120, f"Missing green leaves/stems: {d_stats}"
            assert d_text.get("insideViewport") and d_text.get("opacity", 0) > 0.9

            page.screenshot(path=str(ARTIFACTS / "desktop-preview.png"))

            # Test mouse drag orbit & double-click pulse
            page.mouse.move(720, 450)
            page.mouse.down()
            page.mouse.move(860, 400, steps=10)
            page.mouse.up()
            page.wait_for_timeout(200)
            page.mouse.dblclick(720, 450)
            page.wait_for_timeout(200)
            assert not errors, f"Desktop interaction errors: {errors}"
            desktop_ctx.close()

            # 2. Mobile 390x844 touch verification
            mobile_ctx = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
            )
            m_page = mobile_ctx.new_page()
            m_errors = []
            m_page.on("pageerror", lambda e: m_errors.append(f"pageerror: {e}"))
            m_page.on(
                "requestfailed",
                lambda r: print(f"MOBILE_REQ_FAILED: {r.url} -> {r.failure}"),
            )
            m_page.on(
                "console",
                lambda m: m_errors.append(f"console.{m.type}: {m.text}")
                if m.type == "error" and "ERR_CONNECTION_CLOSED" not in m.text
                else None,
            )

            m_page.goto(base_url, wait_until="domcontentloaded")
            m_page.wait_for_timeout(3600)
            m_page.evaluate("window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0)")
            m_page.wait_for_timeout(120)

            m_stats = analyze_canvas_colors(m_page)
            m_text = verify_dedication_box(m_page)
            print("MOBILE_STATS:", m_stats)
            print("MOBILE_TEXT:", m_text)

            assert not m_errors, f"Mobile console/page errors: {m_errors}"
            assert m_stats.get("nonBlack", 0) > 2500, f"Mobile canvas too empty: {m_stats}"
            assert m_text.get("insideViewport") and m_text.get("opacity", 0) > 0.9

            m_page.screenshot(path=str(ARTIFACTS / "mobile-preview.png"))
            mobile_ctx.close()

            # 3. OG Share Card 1200x630 capture
            og_ctx = browser.new_context(viewport={"width": 1200, "height": 630})
            og_page = og_ctx.new_page()
            og_page.goto(base_url, wait_until="domcontentloaded")
            og_page.wait_for_timeout(3400)
            og_page.evaluate(
                """() => {
                  const hint = document.getElementById('touch-hint');
                  if (hint) hint.style.display = 'none';
                  window.__lilyRenderer && window.__lilyRenderer.renderStaticSnapshot(1.0);
                }"""
            )
            og_page.wait_for_timeout(120)
            og_page.screenshot(path=str(OG_OUT))
            og_ctx.close()

            # 4. Also verify standalone lily.html opens cleanly
            st_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            st_page = st_ctx.new_page()
            st_errors = []
            st_page.on("pageerror", lambda e: st_errors.append(f"pageerror: {e}"))
            st_page.goto(f"http://127.0.0.1:{port}/lily.html", wait_until="domcontentloaded")
            st_page.wait_for_timeout(2000)
            st_stats = analyze_canvas_colors(st_page)
            assert not st_errors, f"Standalone lily.html errors: {st_errors}"
            assert st_stats.get("nonBlack", 0) > 1500
            st_ctx.close()

            browser.close()
            print("ALL VISUAL & INTERACTION CHECKS PASSED!")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
