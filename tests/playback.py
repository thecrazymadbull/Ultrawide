"""Check the installed extension's keyboard toggle and rendered video pixels."""
from contextlib import closing
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "Wideframe"


def pixel(video, x, y):
    return Image.open(BytesIO(video.screenshot())).convert("RGB").getpixel((x, y))


def orange(rgb):
    return rgb[0] > 170 and rgb[1] > 70 and rgb[2] < 70


def main():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT / "tests"))
    with closing(ThreadingHTTPServer(("127.0.0.1", 0), handler)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with TemporaryDirectory() as profile, sync_playwright() as playwright:
            context = playwright.chromium.launch_persistent_context(
                profile, channel="chromium", headless=True,
                args=[f"--disable-extensions-except={EXTENSION}", f"--load-extension={EXTENSION}"],
            )
            try:
                page = context.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/player.html")
                page.bring_to_front()
                page.wait_for_function("document.querySelector('video').readyState >= 2")
                video = page.locator("video")
                assert orange(pixel(video, 320, 135)), "Test clip has no visible picture"
                assert max(pixel(video, 320, 12)) < 35, "Expected an encoded top bar"
                page.keyboard.press("Alt+Shift+KeyZ")
                page.wait_for_function("""() => {
                    const v = document.querySelector('video');
                    const inset = v.style.getPropertyValue('object-view-box');
                    return parseFloat(inset.replace('inset(', '')) > 10;
                }""")
                assert orange(pixel(video, 320, 12)), "Top bar still visible after Auto"
                page.reload()
                page.wait_for_function("document.querySelector('video').style.objectFit === 'contain'")
                page.keyboard.press("Alt+Shift+KeyZ")
                page.wait_for_function("document.querySelector('video').style.objectFit === ''")
                assert max(pixel(video, 320, 12)) < 35, "Original framing was not restored"
                print("PASS: actual playback, rendered crop, remembered site settings, reset")
            finally:
                context.close()
                server.shutdown()


if __name__ == "__main__":
    main()
