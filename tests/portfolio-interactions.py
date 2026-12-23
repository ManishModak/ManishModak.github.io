"""Portfolio browser regression checks. Run locally with Python + Playwright."""
import argparse
import os
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]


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


def monitor(page):
    errors, warnings, requests = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: warnings.append(message.text)
            if "Blocked aria-hidden" in message.text else None)
    page.on("request", lambda request: requests.append(request.url))
    # Everything under test is local. Do not depend on live third-party services.
    page.context.route("https://**/*", lambda route: route.abort())
    return errors, warnings, requests


def wait_detail(page, title):
    page.wait_for_function("title => document.querySelector('#detail-title')?.textContent === title", arg=title)
    page.wait_for_function("document.activeElement.id === 'detail-back'")


def wait_closed(page):
    page.wait_for_function("document.querySelector('#detail-page').inert")


def test_interactions(browser, url, width, height, theme="dark"):
    mobile = width < 500
    with browser.new_context(
        viewport={"width": width, "height": height},
        reduced_motion="reduce",
        is_mobile=mobile,
        has_touch=mobile,
        permissions=["clipboard-read", "clipboard-write"],
    ) as context:
        context.add_init_script(f"try {{ localStorage.setItem('manish-portfolio-theme', '{theme}') }} catch {{}}")
        page = context.new_page()
        errors, warnings, requests = monitor(page)

        def activate(locator):
            if mobile:
                locator.tap()
            else:
                locator.click()

        page.goto(url, wait_until="domcontentloaded")
        page.locator(".tile").first.wait_for()
        assert page.locator("html").get_attribute("data-theme") == theme
        page.evaluate("document.fonts.ready")
        assert page.locator(".tile").count() >= 6
        assert page.locator(".tile-link--primary").count() >= 6
        assert page.locator("video.tile-video[src]").count() == 0
        assert not any(request.endswith(".mp4") for request in requests)

        # Native section anchors preserve URL, active state and browser history.
        navlinks = page.locator(".nav-link")
        assert navlinks.count() == 4
        for target in page.locator(".nav a").all():
            bounds = target.bounding_box()
            assert bounds and bounds["width"] >= 44 and bounds["height"] >= 44, (
                target.inner_text(), bounds
            )
        for anchor in ["#work", "#experience", "#about", "#contact"]:
            activate(page.locator(f'.nav-link[href="{anchor}"]'))
            page.wait_for_function(
                """anchor => location.hash === anchor &&
                    document.querySelectorAll('.nav-link[aria-current]').length === 1 &&
                    document.querySelector('.nav-link[aria-current]').getAttribute('href') === anchor""",
                arg=anchor,
            )
        page.go_back()
        page.wait_for_function("location.hash === '#about' && document.querySelector('.nav-link[aria-current]')?.hash === '#about'")
        activate(page.locator(".nav-logo"))
        page.wait_for_function("location.hash === '#hero' && !document.querySelector('.nav-link[aria-current]')")
        page.evaluate("window.scrollTo({top: document.scrollingElement.scrollHeight, behavior:'instant'})")
        page.wait_for_function("document.querySelector('.nav-link[aria-current]')?.hash === '#contact'")

        page.goto(url)
        film = page.locator("#hero-film")
        hero = page.locator("#hero-play")
        assert film.evaluate("(video) => video.paused")
        activate(hero)
        page.wait_for_function("!document.querySelector('#hero-film').paused && document.querySelector('#hero-film').readyState >= 2")
        assert "Pause" in hero.inner_text()
        activate(hero)
        assert film.evaluate("(video) => video.paused")

        # Featured inspection is explicit, non-rotating and does not load other videos early.
        inference = page.locator('[data-feature="mobilespec"]')
        activate(inference)
        assert inference.get_attribute("aria-pressed") == "true"
        assert not film.is_visible()
        assert "5.39" in page.locator('#feature-stage .benchmark').get_attribute("aria-label")
        assert page.locator('[data-feature-panel="mobilespec"]').evaluate("""panel => {
            const viewport = document.querySelector('.feature-stage').getBoundingClientRect();
            const box = panel.getBoundingClientRect();
            return box.right <= viewport.right + 1 &&
                [...panel.querySelectorAll('.benchmark-number')].every(number =>
                    number.getBoundingClientRect().right <= box.right &&
                    number.getBoundingClientRect().left >= box.left);
        }"""), "Feature panel and measured values must fit within the stage"
        assert page.locator(".feature-arrow").get_attribute("href") == "projects/mobilespec/"
        assert not any(request.endswith("unroll.mp4") for request in requests)
        data_button = page.locator('[data-feature="black-box"]')
        activate(data_button)
        data_panel = page.locator('[data-feature-panel="black-box"]')
        assert data_panel.is_visible()
        assert data_panel.locator("video").get_attribute("src") is None
        assert page.locator(".feature-arrow").get_attribute("href") == "projects/black-box/"
        activate(data_panel.locator("button.media-toggle"))
        page.wait_for_function("!document.querySelector('[data-feature-panel=black-box] video').paused && document.querySelector('[data-feature-panel=black-box] video').readyState >= 2")
        activate(page.locator('[data-feature="ourora-connect"]'))
        assert data_panel.locator("video").evaluate("(video) => video.paused")
        assert film.is_visible() and film.evaluate("(video) => video.paused")
        assert page.locator(".feature-arrow").get_attribute("href") == "projects/ourora-connect/"
        assert page.locator(".feature-picker button[aria-pressed=true]").count() == 1

        tile = page.locator(".tile").filter(has=page.locator(".media-toggle")).first
        button = tile.locator(".media-toggle")
        activate(button)
        page.wait_for_function("[...document.querySelectorAll('.tile-video')].some(video => !video.paused && video.readyState >= 2)")
        assert "Pause" in button.inner_text()
        assert page.locator("#detail-page").evaluate("(detail) => detail.inert")
        activate(button)
        assert tile.locator("video").evaluate("(video) => video.paused")

        link = page.locator('.tile[data-id="ourora-connect"] .tile-link--primary')
        assert link.get_attribute("href") == "projects/ourora-connect/"
        if not mobile:
            with context.expect_page() as standalone:
                link.click(modifiers=["Control"])
            opened_page = standalone.value
            opened_page.wait_for_load_state("domcontentloaded")
            assert opened_page.url.endswith("/projects/ourora-connect/")
            opened_page.close()
            assert page.locator("#detail-page").evaluate("(detail) => detail.inert")
        ourora = page.locator('.tile[data-id="ourora-connect"]')
        activate(ourora.locator(".tile-thumb"))
        wait_detail(page, "Ourora Connect")
        activate(page.locator("#detail-back"))
        wait_closed(page)
        page.wait_for_function("document.activeElement.dataset.detailOpen === 'ourora-connect'")
        source = ourora.locator(".tile-links a:not(.tile-link--primary)").first
        with page.expect_popup() as opened:
            activate(source)
        opened.value.close()
        assert page.locator("#detail-page").evaluate("(detail) => detail.inert")
        link.focus()
        page.keyboard.press("Enter")
        wait_detail(page, "Ourora Connect")
        assert page.locator(".content-wrapper").evaluate("(wrapper) => wrapper.inert")
        page.keyboard.press("Shift+Tab")
        assert page.locator(".cs-next").evaluate("(next) => document.activeElement === next")
        page.keyboard.press("Tab")
        assert page.locator("#detail-back").evaluate("(back) => document.activeElement === back")
        stage = page.locator(".cs-stage-screen video")
        assert stage.evaluate("(video) => video.paused")
        thumbs = page.locator(".cs-thumb")
        assert thumbs.count() >= 2
        assert thumbs.nth(0).get_attribute("aria-pressed") == "true"
        activate(thumbs.nth(1))
        assert thumbs.nth(1).get_attribute("aria-pressed") == "true"
        assert thumbs.nth(0).get_attribute("aria-pressed") == "false"
        assert stage.evaluate("(video) => video.paused")
        page.keyboard.press("Escape")
        wait_closed(page)
        page.wait_for_function("document.activeElement.dataset.detailOpen === 'ourora-connect'")
        assert page.url == url
        page.go_forward()
        wait_detail(page, "Ourora Connect")
        page.go_back()
        wait_closed(page)
        activate(link)
        wait_detail(page, "Ourora Connect")
        activate(page.locator(".cs-next"))
        page.wait_for_function("document.querySelector('#detail-title')?.textContent !== 'Ourora Connect'")
        activate(page.locator("#detail-back"))
        wait_closed(page)

        page.goto("about:blank")
        page.goto(url + "#detail/ourora-connect")
        wait_detail(page, "Ourora Connect")
        activate(page.locator("#detail-back"))
        wait_closed(page)
        assert page.url.endswith("#work")
        page.goto(url + "#detail/%ZZ")
        assert page.locator(".tile").count() >= 6
        assert page.locator("#detail-page").evaluate("(detail) => detail.inert")

        impacts = page.evaluate("window.PORTFOLIO_DATA.experience.filter(role => role.impact).map(role => role.impact)")
        assert page.locator(".role-impact").all_text_contents() == impacts
        assert impacts, "Experience should expose accomplishments without expanding details."
        disclosure = page.locator(".role-disclosure").first
        assert disclosure.locator(".role-points li").count()
        assert not disclosure.evaluate("(details) => details.open")
        activate(disclosure.locator("summary"))
        assert disclosure.evaluate("(details) => details.open")

        copy = page.locator("[data-copy]").first
        address = copy.get_attribute("data-copy")
        activate(copy)
        page.wait_for_function("document.querySelector('.copy-status')?.textContent === 'Email address copied.'")
        assert page.evaluate("navigator.clipboard.readText()") == address
        assert not errors, errors
        assert not warnings, warnings
        print(f"PASS {width}×{height}: 44px navigation targets, native hash/back/active state, "
              "deferred media, actual film and tile playback, gallery/keyboard, "
              "detail history/deep links, disclosure and clipboard")


def test_edges(browser, url, theme="dark"):
    with browser.new_context(viewport={"width": 1440, "height": 900}) as context:
        context.add_init_script(f"try {{ localStorage.setItem('manish-portfolio-theme', '{theme}') }} catch {{}}")
        page = context.new_page()
        errors, warnings, requests = monitor(page)
        page.goto(url, wait_until="domcontentloaded")
        page.locator(".tile").first.wait_for()
        assert not any(request.endswith(".mp4") for request in requests)
        page.locator("#hero-play").click()
        page.wait_for_function("!document.querySelector('#hero-film').paused")
        page.locator("#contact").scroll_into_view_if_needed()
        page.wait_for_function("document.querySelector('#hero-film').paused")

        tile = page.locator('.tile[data-id="black-box"]')
        tile.locator(".media-toggle").click()
        page.wait_for_function("!document.querySelector('.tile[data-id=black-box] video').paused")
        tile.locator(".tile-link--primary").click()
        wait_detail(page, "Black Box")
        assert tile.locator("video").evaluate("(video) => video.paused")
        stage = page.locator(".cs-stage-screen video")
        stage.scroll_into_view_if_needed()
        stage.evaluate("(video) => video.play()")
        page.wait_for_function("!document.querySelector('.cs-stage-screen video').paused")
        page.locator(".cs-thumb").nth(0).click()
        assert stage.evaluate("(video) => !video.paused")
        page.locator(".cs-thumb").nth(1).click()
        page.wait_for_function("document.querySelector('.cs-thumb:nth-child(2)').getAttribute('aria-pressed') === 'true'")
        assert stage.evaluate("(video) => video.paused")
        page.locator("#detail-back").click()
        wait_closed(page)

        necro = page.locator('.tile[data-id="necro-pet"]')
        button = necro.locator(".media-toggle")
        media_path = necro.locator("video").get_attribute("data-src")
        page.route("**/" + media_path, lambda route: route.abort())
        button.click()
        page.wait_for_function("document.querySelector('.tile[data-id=necro-pet] .media-toggle').textContent.includes('Retry')")
        assert "could not play" in necro.locator(".media-status").inner_text()
        page.unroute("**/" + media_path)
        button.click()
        page.wait_for_function("!document.querySelector('.tile[data-id=necro-pet] video').paused && document.querySelector('.tile[data-id=necro-pet] video').readyState >= 2")

        page.evaluate("Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true})")
        page.locator("[data-copy]").click()
        assert "Could not copy" in page.locator(".copy-status").inner_text()
        assert not page.locator(".copy-status").evaluate("(status) => status.classList.contains('sr-only')")

        page.goto("about:blank")
        image_path = "**/images/mobilespec/phase-policy.webp"
        page.route(image_path, lambda route: route.abort())
        page.goto(url + "#detail/mobilespec", wait_until="domcontentloaded")
        retry = page.locator(".cs-media-retry")
        retry.wait_for()
        page.unroute(image_path)
        retry.click()
        page.wait_for_function("document.querySelector('.cs-stage-screen img')?.naturalWidth > 0")
        assert page.locator("#detail-page").evaluate("(detail) => detail.contains(document.activeElement)")

        ids = page.evaluate("Object.keys(window.PROJECT_DETAILS)")
        for case_id in ids:
            page.goto("about:blank")
            page.goto(url + "#detail/" + case_id, wait_until="domcontentloaded")
            page.locator("#detail-title").wait_for()
            page.wait_for_function("document.activeElement.id === 'detail-back'")
            assert not page.locator("#detail-page").evaluate("(detail) => detail.inert")
            assert page.locator(".cs-stage video").evaluate_all("(videos) => videos.every(video => video.paused)")
            page.locator("#detail-back").click()
            wait_closed(page)
            assert page.url.endswith("#work"), (case_id, page.url)
        assert not errors, errors
        assert not warnings, warnings
        print(f"PASS normal-motion edge checks: offscreen/modal pauses, gallery no-restart/switch, "
              f"media failure/retry, visible clipboard failure and all {len(ids)} direct case URLs")


def test_no_javascript(browser, url):
    with browser.new_context(java_script_enabled=False, viewport={"width": 390, "height": 844}) as context:
        page = context.new_page()
        page.goto(url, wait_until="domcontentloaded")
        assert page.locator("html").get_attribute("data-theme") == "dark"
        assert not page.locator(".nav [data-theme-toggle]").is_visible()
        assert not page.locator("#hero-play").is_visible()
        assert not page.locator(".feature-picker").is_visible()
        assert not page.locator("[data-copy]").is_visible()
        assert page.locator('noscript .fallback-list a[href^="projects/"]').count() == 6
        page.goto(url + "#detail/ourora-connect")
        assert page.locator('li[id="detail/ourora-connect"]').is_visible()
        page.locator('li[id="detail/ourora-connect"] a').click()
        assert page.url.endswith("/projects/ourora-connect/")
        assert "Ourora Connect" in page.locator("h1").inner_text()
        page.goto(url)
        page.locator(".proof").first.click()
        assert page.url.endswith("/projects/ourora-connect/")
        print("PASS JavaScript disabled: project index, navigation, legacy hash anchor and standalone case page")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", action="append", type=int,
                        help="Viewport width; repeat to test more than one. Default: 1440, 390, 320.")
    parser.add_argument("--theme", choices=["dark", "light"], default="dark")
    args = parser.parse_args()
    executable = os.environ.get("CHROMIUM_EXECUTABLE")
    launch = {"headless": True}
    if executable:
        launch["executable_path"] = executable

    with local_site() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(**launch)
        try:
            for width in args.width or [1440, 390, 320]:
                test_interactions(browser, url, width, 900 if width >= 500 else 844, args.theme)
            test_edges(browser, url, args.theme)
            test_no_javascript(browser, url)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
