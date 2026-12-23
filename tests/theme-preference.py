"""Verify the two portfolio schemes, persisted preference and progressive fallback."""
import os
import threading
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
KEY = "manish-portfolio-theme"
PROFILES = [(1440, 900), (768, 1024), (390, 844), (320, 568)]
IDS = ("ourora-connect", "mobilespec", "pcbuildsage", "parallax-connect", "black-box", "necro-pet")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def site():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT))
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def assert_theme(page, theme):
    assert page.locator("html").get_attribute("data-theme") == theme
    assert page.evaluate("getComputedStyle(document.documentElement).colorScheme") == theme
    assert page.locator('meta[name="theme-color"]').get_attribute("content") == (
        "#0d1413" if theme == "dark" else "#f5f3ed"
    )
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    for toggle in page.locator("[data-theme-toggle]").all():
        if toggle.is_visible():
            rect = toggle.bounding_box()
            assert rect["width"] >= 44 and rect["height"] >= 44
            assert toggle.get_attribute("aria-label") == "Switch to " + (
                "light" if theme == "dark" else "dark"
            ) + " theme"


def test_profile(browser, base, width, height):
    with browser.new_context(viewport={"width": width, "height": height},
                             color_scheme="light", reduced_motion="reduce",
                             is_mobile=width <= 390, has_touch=width <= 390) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base)
        toggle = page.locator(".nav [data-theme-toggle]")
        toggle.wait_for()
        assert_theme(page, "dark")
        toggle.focus()
        page.keyboard.press("Space")
        assert_theme(page, "light")
        assert toggle.evaluate("(e) => document.activeElement === e")
        assert page.evaluate(f"localStorage.getItem('{KEY}')") == "light"
        page.reload()
        assert_theme(page, "light")
        page.locator(".proof").first.click()
        page.locator("#detail-title").wait_for()
        assert_theme(page, "light")
        modal_toggle = page.locator(".detail-topbar [data-theme-toggle]")
        modal_toggle.click()
        assert_theme(page, "dark")
        assert modal_toggle.evaluate("(e) => document.activeElement === e")
        assert page.locator("#detail-page").evaluate("(e) => !e.inert")
        page.locator("#detail-back").click()
        page.wait_for_function("document.querySelector('#detail-page').inert")
        assert_theme(page, "dark")
        for case_id in IDS:
            page.goto(base + "projects/" + case_id + "/", wait_until="domcontentloaded")
            assert_theme(page, "dark")
            standalone = page.locator("[data-theme-toggle]")
            standalone.click()
            assert_theme(page, "light")
            page.reload()
            assert_theme(page, "light")
            standalone.click()
            assert_theme(page, "dark")
        page.goto(base)
        assert_theme(page, "dark")
        other = context.new_page()
        other.goto(base + "projects/mobilespec/")
        other.locator("[data-theme-toggle]").click()
        page.wait_for_function("document.documentElement.dataset.theme === 'light'")
        assert_theme(page, "light")
        other.close()
        page.reload()
        assert_theme(page, "light")
        assert not errors, errors
        print(f"PASS {width}x{height}: keyboard toggle, persistence, modal, six static routes, cross-tab sync")


def test_fallback(browser, base):
    with browser.new_context(java_script_enabled=False) as context:
        page = context.new_page()
        for path in ("", "projects/ourora-connect/", "projects/mobilespec/"):
            page.goto(base + path)
            assert_theme(page, "dark")
            assert all(not toggle.is_visible() for toggle in page.locator("[data-theme-toggle]").all())
        print("PASS no-JS dark default and hidden unsupported controls")

    with browser.new_context() as context:
        context.add_init_script("""Object.defineProperty(window, 'localStorage', {
            get() { throw new DOMException('blocked', 'SecurityError'); }
        });""")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        assert_theme(page, "dark")
        page.locator(".nav [data-theme-toggle]").click()
        assert_theme(page, "light")
        assert not errors, errors
        print("PASS blocked storage: theme still switches in current document")


if __name__ == "__main__":
    executable = os.environ.get("CHROMIUM_EXECUTABLE")
    with site() as base, sync_playwright() as p:
        browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
        try:
            for width, height in PROFILES:
                test_profile(browser, base, width, height)
            test_fallback(browser, base)
        finally:
            browser.close()
