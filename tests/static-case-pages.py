"""Regression checks for the shareable, no-JavaScript project routes.

Run: node scripts/build-case-pages.mjs --check
     python tests/static-case-pages.py
Optional: CHROMIUM_EXECUTABLE=/usr/bin/chromium
          PORTFOLIO_CASE_PROOF=/tmp/case-pages-proof
"""

import os
import subprocess
import threading
import time
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
IDS = {
    "ourora-connect", "mobilespec", "pcbuildsage",
    "parallax-connect", "black-box", "necro-pet",
}
PROFILES = [(1440, 900), (768, 1024), (390, 844), (320, 568)]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


@contextmanager
def local_site():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=ROOT))
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def assert_fit(page, width):
    assert page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"), width
    assert page.locator("h1").is_visible()
    assert page.locator(".detail-topbar").bounding_box()["width"] <= width + 1
    assert page.locator(".case-stage").evaluate("(node) => node.scrollWidth <= node.clientWidth + 1")


def assert_playing(video):
    # Playwright's rAF-based wait_for_function cannot poll with site JS disabled.
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        state = video.evaluate("(v) => ({paused: v.paused, ready: v.readyState, error: v.error?.message, src: v.currentSrc})")
        if not state["paused"] and state["ready"] >= 2:
            return
        time.sleep(0.05)
    raise AssertionError(state)


def test_page(page, base, case_id, width, height, proof, tested_videos):
    requests, failures, errors = [], [], []
    request_handler = lambda request: requests.append(request.url)
    failure_handler = lambda response: failures.append((response.status, response.url)) if response.status >= 400 else None
    error_handler = lambda error: errors.append(str(error))
    page.on("request", request_handler)
    page.on("response", failure_handler)
    page.on("pageerror", error_handler)
    url = base + "projects/" + case_id + "/"
    assert page.goto(url, wait_until="load").status == 200
    page.evaluate("document.fonts.ready")
    assert_fit(page, width)
    title = page.locator("h1").inner_text()
    assert title and page.title() == f"{title} | Manish Modak"
    expected_canonical = "https://manishmodak.github.io/projects/" + case_id + "/"
    assert page.locator('link[rel=canonical]').get_attribute("href") == expected_canonical
    assert page.locator('meta[property="og:url"]').get_attribute("content") == expected_canonical
    assert page.locator('meta[property="og:title"]').get_attribute("content") == page.title()
    assert page.locator('meta[property="og:description"]').get_attribute("content")
    og_image = page.locator('meta[property="og:image"]').get_attribute("content")
    assert og_image.startswith("https://manishmodak.github.io/images/")
    assert page.request.head(base + urlparse(og_image).path.lstrip("/")).ok
    # Only the optional theme preference uses script. All project content, media,
    # and navigation must remain native and usable with JavaScript disabled.
    assert page.locator("script").count() == 1
    assert page.locator("script").get_attribute("src") == "../../js/theme.js"
    assert not page.locator("[data-theme-toggle]").is_visible()
    assert page.locator("html").get_attribute("data-theme") == "dark"
    assert page.locator(".cs-lead").inner_text().strip()
    assert page.locator(".cs-section").count() >= 1
    assert page.locator(".case-stage video").evaluate_all("(nodes) => nodes.every(n => n.controls && n.preload === 'none' && n.playsInline && n.paused)")
    assert not any(urlparse(request).path.endswith((".mp4", ".webm", ".mov")) for request in requests), requests

    if proof and width in (1440,390):
        page.screenshot(path=proof / f"{case_id}-{width}.png")

    first = page.locator(".case-artifact").first
    first.scroll_into_view_if_needed()
    primary = first.locator("img,video")
    assert primary.is_visible()
    assert primary.bounding_box()["width"] > 40
    if primary.evaluate("(el) => el.tagName === 'IMG'"):
        primary.evaluate("(img) => img.decode()")
        assert primary.evaluate("(img) => img.naturalWidth > 0")
    else:
        assert page.request.head(primary.evaluate("(video) => video.poster")).ok
        assert page.request.head(primary.evaluate("(video) => video.src")).ok
        if width == 1440:
            # Native Chromium keyboard play control, not site JavaScript.
            primary.focus()
            primary.press("Space")
            assert_playing(primary)
            tested_videos.add(primary.get_attribute("src"))
            primary.evaluate("(video) => video.pause()")

    for detail in page.locator(".case-gallery-item").all():
        summary = detail.locator("summary")
        summary.scroll_into_view_if_needed()
        thumb = summary.locator("img")
        thumb.evaluate("(img) => img.decode()")
        assert thumb.evaluate("(img) => img.naturalWidth > 0")
        assert summary.bounding_box()["height"] >= 44
        assert not detail.evaluate("(node) => node.open")
        summary.focus()
        summary.press("Enter")
        assert detail.evaluate("(node) => node.open")
        artifact = detail.locator(".case-artifact")
        playable = artifact.locator("img,video")
        playable.scroll_into_view_if_needed()
        assert playable.is_visible()
        assert_fit(page, width)
        if playable.evaluate("(el) => el.tagName === 'IMG'"):
            playable.evaluate("(img) => img.decode()")
            assert playable.evaluate("(img) => img.naturalWidth > 0")
        else:
            assert playable.evaluate("(video) => video.controls && video.paused && video.preload === 'none'")
            assert page.request.head(playable.evaluate("(video) => video.poster")).ok
            assert page.request.head(playable.evaluate("(video) => video.src")).ok
            if width == 1440:
                playable.focus()
                playable.press("Space")
                assert_playing(playable)
                assert playable.evaluate("(video) => video.readyState >= 2 && !video.paused")
                tested_videos.add(playable.get_attribute("src"))
                playable.evaluate("(video) => video.pause()")
        summary.press("Enter")
        assert not detail.evaluate("(node) => node.open")

    for link in page.locator("main a[href], .case-topbar a[href]").all():
        href = link.evaluate("(el) => el.href")
        if href.startswith(base):
            assert page.request.head(href.split("#")[0]).ok, href

    next_link = page.locator(".cs-next")
    expected_next = next_link.evaluate("(el) => el.href")
    assert expected_next != url
    next_link.click()
    assert page.url == expected_next
    assert page.locator("h1").is_visible()
    page.go_back(wait_until="load")
    assert page.url == url
    assert page.locator("h1").inner_text() == title

    page.locator('.detail-back-btn').click()
    assert page.url == base + "#work"
    assert page.locator("#work").is_visible()
    # Do not count third-party paths: all test traffic must stay local.
    assert all(request.startswith(base) for request in requests)
    assert not failures, failures
    assert not errors, errors
    page.remove_listener("request", request_handler)
    page.remove_listener("response", failure_handler)
    page.remove_listener("pageerror", error_handler)
    print(f"PASS {case_id:16} {width}x{height} no-JS")


def main():
    subprocess.run(["node", str(ROOT / "scripts/build-case-pages.mjs"), "--check"], cwd=ROOT, check=True)
    assert {path.parent.name for path in ROOT.glob("projects/*/index.html")} == IDS
    executable = os.getenv("CHROMIUM_EXECUTABLE")
    proof_dir = os.getenv("PORTFOLIO_CASE_PROOF")
    proof = Path(proof_dir) if proof_dir else None
    if proof:
        proof.mkdir(parents=True, exist_ok=True)
    tested_videos = set()
    with local_site() as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(**({"executable_path": executable} if executable else {}))
        for width, height in PROFILES:
            with browser.new_context(
                java_script_enabled=False,
                viewport={"width": width, "height": height},
                is_mobile=width <= 390,
                has_touch=width <= 390,
                reduced_motion="reduce",
            ) as context:
                context.route("https://**/*", lambda route: route.abort())
                page = context.new_page()
                for case_id in sorted(IDS):
                    test_page(page, base, case_id, width, height, proof, tested_videos)
        browser.close()
    print(f"PASS {len(IDS) * len(PROFILES)} cases; {len(tested_videos)} actual video decodes")


if __name__ == "__main__":
    main()
