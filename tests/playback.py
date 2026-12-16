"""Test Wideframe against the visible pixels of a letterboxed video."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep

from PIL import Image
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "Wideframe"


def orange(rgb):
    red, green, blue = rgb
    return red > 170 and green > 70 and blue < 70


def black(rgb):
    return max(rgb) < 35


def wait_for_pixel(video, point, expected, description):
    deadline = monotonic() + 12
    while True:
        with Image.open(BytesIO(video.screenshot())) as image:
            color = image.convert("RGB").getpixel(point)

        if expected(color):
            return

        if monotonic() >= deadline:
            crop = video.evaluate(
                "v => getComputedStyle(v).getPropertyValue('object-view-box')"
            )
            raise AssertionError(
                f"{description}. Pixel {point} was RGB {color}. "
                f"Browser reported crop: {crop!r}"
            )

        sleep(0.2)


def main():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT / "tests"))

    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()

        try:
            with TemporaryDirectory() as profile, sync_playwright() as playwright:
                context = playwright.chromium.launch_persistent_context(
                    profile,
                    channel="chromium",
                    headless=True,
                    args=[
                        f"--disable-extensions-except={EXTENSION}",
                        f"--load-extension={EXTENSION}",
                    ],
                )

                try:
                    page = context.new_page()
                    page.goto(f"http://127.0.0.1:{server.server_port}/player.html")
                    page.bring_to_front()
                    video = page.locator("video")

                    wait_for_pixel(video, (320, 135), orange, "Expected visible video")
                    wait_for_pixel(video, (320, 12), black, "Expected original top bar")

                    page.keyboard.press("Alt+Shift+KeyZ")
                    wait_for_pixel(video, (320, 12), orange, "Auto did not remove the top bar")

                    page.reload()
                    wait_for_pixel(video, (320, 135), orange, "Video did not reload")
                    wait_for_pixel(video, (320, 12), orange, "Auto did not resume after reload")

                    page.keyboard.press("Alt+Shift+KeyZ")
                    wait_for_pixel(video, (320, 12), black, "Original top bar did not return")
                    wait_for_pixel(video, (320, 135), orange, "Video disappeared after reset")

                    print("PASS: playback, automatic crop, saved settings, and original framing")
                finally:
                    context.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
