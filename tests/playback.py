"""Exercise framing with real Chromium playback and screenshots."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_pixels(video, expected, description):
    deadline = monotonic() + 12
    while True:
        with Image.open(BytesIO(video.screenshot())) as image:
            frame = image.convert("RGB")
            actual = {point: frame.getpixel(point) for point in expected}
        if all(max(abs(a-b) for a, b in zip(actual[p], rgb)) <= 40
               for p, rgb in expected.items()):
            return
        if monotonic() >= deadline:
            crop = video.evaluate("v => getComputedStyle(v).getPropertyValue('object-view-box')")
            raise AssertionError(f"{description}: {actual}; crop={crop!r}")
        sleep(0.2)


def exercise(context, url):
    page = context.new_page()
    page.goto(url)
    page.bring_to_front()
    video = page.locator("video")
    black, orange = (0, 0, 0), (255, 165, 0)
    # The movie is wider than the player even after trimming its encoded bars.
    # y=24 should show the movie; y=4 should keep the small residual margin.
    before = {(320, 135): orange, (320, 24): black}
    after = {(320, 24): orange, (320, 4): black}
    check_pixels(video, before, "original letterbox")
    page.get_by_role("button", name="Fullscreen").click()
    first_mode = page.locator("button[data-mode]").first
    assert first_mode.inner_text() == "Original"
    assert first_mode.get_attribute("aria-pressed") == "true"
    page.evaluate("document.exitFullscreen()")
    page.keyboard.press("Alt+Shift+KeyZ")
    check_pixels(video, after, "remove only encoded bars")
    # Reuse the element. The second half of this clip has a smaller bright
    # center that the unlocked detector would mistake for deeper black bars.
    def seek_to(seconds):
        video.evaluate("""async (v,t) => {
          v.pause();
          await new Promise(done=>{
            v.addEventListener('seeked',done,{once:true});
            v.currentTime=t;
          });
        }""", seconds)

    video.evaluate("v => {v.src='dark-scene.webm';v.load()}")
    page.wait_for_function("document.querySelector('video').readyState >= 2")
    seek_to(0.5)
    page.wait_for_timeout(2300)  # Allow three detector samples on the bright scene.
    check_pixels(video, after, "first crop on replacement media")
    crop = video.evaluate("v=>v.style.getPropertyValue('object-view-box')")
    seek_to(5.5)
    for _ in range(8):
        page.wait_for_timeout(450)
        assert video.evaluate("v=>v.style.getPropertyValue('object-view-box')") == crop, "dark scene changed a locked crop"
    video.evaluate("v=>{v.src='corners.webm';v.load();return v.play()}")
    check_pixels(video, {(100,15):(255,0,0), (540,255):(255,255,0)}, "new source releases crop lock")
    page.reload()
    check_pixels(video, after, "remember Auto after reload")
    page.keyboard.press("Alt+Shift+KeyZ")
    check_pixels(video, before, "restore original framing")

    page.goto(url + "?corners")
    markers = {(100, 15): (255, 0, 0), (540, 15): (0, 255, 0),
               (100, 255): (0, 0, 255), (540, 255): (255, 255, 0)}
    check_pixels(video, markers, "original four corner markers")
    page.keyboard.press("Alt+Shift+KeyZ")
    page.wait_for_function("document.querySelector('video').style.objectFit === 'contain'")
    # Observe multiple detector cycles, including the three-sample decision.
    for _ in range(5):
        check_pixels(video, markers, "Auto must preserve four corners")
        page.wait_for_timeout(600)

    page.get_by_role("button", name="Fullscreen").click()
    menu = page.get_by_role("combobox", name="Wideframe framing")
    expect(page.locator("button[data-mode]:visible")).to_have_text(
        ["Original", "Remove black bars only", "Elastic stretch"], timeout=10000)
    assert menu.is_visible()
    assert page.get_by_role("tab", name="More", exact=True).count() == 0
    menu.select_option("fill")
    # Leave the pointer on the clicked button, exactly as during playback.
    host = menu.evaluate_handle("b => b.getRootNode().host")
    page.wait_for_function("h => h.style.pointerEvents === 'none' && h.style.opacity === '0'", arg=host, timeout=6500)
    assert video.evaluate("v => !v.paused")
    page.mouse.move(20, 20)
    page.wait_for_function("h => h.style.pointerEvents === 'auto'", arg=host)
    menu.select_option("fill")
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, {(100, 15): (128, 128, 128), (320, 135): (128, 128, 128)},
                 "explicit Fill crops the markers")
    page.get_by_role("button", name="Fullscreen").click()
    page.get_by_role("button", name="Original", exact=True).click()
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, markers, "fullscreen Original restores corners")
    page.get_by_role("button", name="Fullscreen").click()
    page.get_by_role("button", name="Remove black bars only", exact=True).click()
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, markers, "fullscreen Remove bars only preserves corners")
    page.get_by_role("button", name="Fullscreen").click()
    page.get_by_role("button", name="Elastic stretch", exact=True).click()
    strength = page.get_by_role("slider", name="Elastic strength")
    assert strength.is_visible()
    page.evaluate("document.exitFullscreen()")
    red, gray = (255, 0, 0), (128, 128, 128)
    check_pixels(video, {(64, 12): red}, "elastic stretches the outer marker")
    # In this 640x270 player Original has 80px side bars. Look directly at
    # the rendered pixels while toggling back to Elastic to prove that the
    # moving edge visits intermediate positions over multiple frames.
    page.keyboard.press("Alt+Shift+KeyZ")
    page.wait_for_function("!document.querySelector('canvas[data-wideframe-morph]')")
    check_pixels(video, markers, "normal before morph")
    page.evaluate("""() => {
      // Reproduce a site where enabling framing resizes the element itself.
      const box=document.querySelector('#player');
      box.classList.add('html5-video-player');box.style.position='relative';
      const style=document.createElement('style');style.id='sized-video';
      style.textContent='#player video {position:absolute;left:80px;width:480px;height:270px}';
      document.head.append(style);
      window.edgePositions = [];
      const deadline=performance.now()+4000;
      function capture() {
        const layer=document.querySelector('canvas[data-wideframe-morph]');
        if(layer && layer.width===640) {
          const row=layer.getContext('2d').getImageData(0,135,320,1).data;
          for(let x=0;x<320;x++) if(row[x*4]>80){
            window.edgePositions.push(x);break;
          }
        }
        if(performance.now()<deadline)requestAnimationFrame(capture);
      }
      requestAnimationFrame(capture);
    }""")
    page.keyboard.press("Alt+Shift+KeyZ")
    page.wait_for_function("new Set(window.edgePositions.filter(x=>x>5 && x<75)).size >= 3")
    check_pixels(video, {(64, 12): red}, "morph reaches elastic framing")
    assert page.evaluate("edgePositions[0] >= 75"), "first frame jumped ahead"
    positions = page.evaluate("edgePositions.slice()")
    assert all(b <= a + 1 for a, b in zip(positions, positions[1:])), positions
    page.keyboard.down("Backquote")
    page.wait_for_function("!document.querySelector('canvas[data-wideframe-morph]')")
    assert video.bounding_box()["width"] == 480
    page.keyboard.up("Backquote")
    page.wait_for_function("!document.querySelector('canvas[data-wideframe-morph]')")
    assert video.bounding_box()["width"] == 640
    check_pixels(video, {(64, 12): red}, "compare restores elastic framing")
    page.evaluate("""() => {
      document.querySelector('#sized-video').remove();
      document.querySelector('#player').classList.remove('html5-video-player');
    }""")
    page.get_by_role("button", name="Fullscreen").click()
    strength.focus()
    strength.press("Home")
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, {(64, 12): gray}, "zero elastic strength uses even stretch")

    page.get_by_role("button", name="Fullscreen").click()
    menu.select_option("custom")
    zoom = page.get_by_role("slider", name="Zoom", exact=True)
    zoom.focus()
    zoom.press("End")
    pan = page.get_by_role("slider", name="Horizontal pan")
    pan.focus()
    pan.press("End")
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, {(100, 15): gray}, "custom zoom crops the markers")
    page.reload()
    page.get_by_role("button", name="Fullscreen").click()
    assert menu.input_value() == "custom"
    assert zoom.input_value() == "300"
    assert pan.input_value() == "100"
    menu.select_option("fill")
    page.evaluate("document.exitFullscreen()")
    check_pixels(video, {(100, 15): gray}, "Zoom to fill exits custom framing")
    print("PASS: letterbox, aspect ratio, reload, shortcut, four corners, fullscreen modes")


def test_image_fullscreen(context):
    """A fullscreen image must not trigger Wideframe, even if the container
    holds a tiny or unloaded <video>. A real fullscreen video still must."""
    page = context.new_page()
    svg = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' "
           "width='640' height='270'%3E%3Crect width='640' height='270' fill='orange'/%3E%3C/svg%3E")
    markup = f"""<style>body{{margin:0}}
      #gallery{{background:#000;width:640px;height:270px;position:relative}}
      #gallery:fullscreen{{width:100vw;height:100vh}}
      img{{width:100%;height:100%;object-fit:contain;display:block}}
      #tiny{{position:absolute;right:8px;bottom:8px;width:40px;height:22px}}</style>
      <div id="gallery"><img src="{svg}">
        <video id="tiny" muted loop autoplay src="/test.webm"></video>
        <video id="poster" preload="none" poster="{svg}" style="position:absolute;inset:0;width:100%;height:100%"></video>
      </div><button id="go" onclick="gallery.requestFullscreen()">Fullscreen</button>"""
    page.route("https://gallery.test/page", lambda route: route.fulfill(
        content_type="text/html", body=markup))
    page.route("https://gallery.test/test.webm", lambda route: route.fulfill(
        content_type="video/webm", path=str(ROOT / "tests" / "corners.webm")))
    page.goto("https://gallery.test/page")
    page.bring_to_front()
    page.wait_for_function("document.querySelector('#tiny').videoWidth > 0")
    # Enable Wideframe so the tiny video is framed while windowed (positive
    # control), then enter fullscreen on the image gallery.
    page.keyboard.press("Alt+Shift+KeyZ")
    page.wait_for_function(
        "document.querySelector('#tiny').style.getPropertyValue('object-view-box') !== ''")
    page.get_by_role("button", name="Fullscreen").click()
    page.wait_for_function("document.fullscreenElement?.id === 'gallery'")
    sleep(1.5)
    assert page.locator("button[data-mode]").count() == 0, "controls appeared over an image"
    assert page.locator("#tiny").evaluate(
        "v => v.style.getPropertyValue('object-view-box')") == "", "framing applied to a stray video"
    # Positive control: the same container with a real, large video is a video viewer.
    page.evaluate("""() => {
      document.querySelector('img').style.display = 'none';
      document.querySelector('#tiny').style.cssText =
        'position:absolute;inset:0;width:100%;height:100%';
    }""")
    expect(page.locator("button[data-mode]").first).to_be_visible(timeout=5000)
    page.close()


def test_x_viewer(context):
    # Local fixture on an intercepted X URL. No account or remote requests.
    page = context.new_page()
    markup = """<style>body{margin:0}video{width:480px;height:270px}
      #viewer{position:fixed;inset:0;background:black;display:grid;place-items:center}</style>
      <video id="feed"></video><div id="viewer" role="dialog"></div>"""
    page.route("https://x.com/wideframe-fixture", lambda route: route.fulfill(
        content_type="text/html", body=markup))
    page.route("https://x.com/test.webm", lambda route: route.fulfill(
        content_type="video/webm", path=str(ROOT / "tests" / "corners.webm")))
    page.goto("https://x.com/wideframe-fixture")
    page.evaluate("""() => {
      const v=document.createElement('video'); v.muted=true; v.loop=true;
      v.id='expanded'; v.src='/test.webm'; document.querySelector('#viewer').append(v);
      return v.play();
    }""")
    page.evaluate("""() => {
      window.playerInputs=[];
      for (const type of ['pointerdown','mousedown','pointerup','mouseup','click']) {
        document.addEventListener(type, e=>{
          window.playerInputs.push(type);
          document.querySelector('#expanded')?.pause();
        }, true);
      }
    }""")
    controls = page.frame_locator('iframe[title="Wideframe controls"]')
    button = controls.get_by_role("button", name="Elastic stretch", exact=True)
    frame = page.locator('iframe[title="Wideframe controls"]')
    host = frame.evaluate_handle("f=>f.getRootNode().host")
    button.click()
    page.wait_for_function("document.querySelector('#expanded').style.objectFit === 'fill'")
    strength = controls.get_by_role("slider", name="Elastic strength")
    strength.click(position={"x": 20, "y": 5})
    expect(strength).not_to_have_value("100")
    controls.get_by_role("combobox", name="Wideframe framing").select_option("custom")
    expect(controls.get_by_role("slider", name="Zoom", exact=True)).to_be_visible()
    button.click()
    assert page.evaluate("window.playerInputs") == []
    assert page.locator("#expanded").evaluate("v => !v.paused")
    assert page.locator("#feed").evaluate("v=>v.style.objectFit")== ""
    assert button.evaluate("b => getComputedStyle(b).backgroundColor") == "rgb(200, 201, 203)"
    # Without moving the pointer, click where the button was after auto-hide.
    # The now-transparent frame must release hit testing back to the player.
    page.wait_for_function(
        "h => !h.isConnected || (h.style.pointerEvents==='none' && h.style.opacity==='0')",
        arg=host, timeout=6500)
    assert host.evaluate("h=>h.isConnected"), "X rebuilt the fullscreen menu while idle"
    page.mouse.down()
    page.mouse.up()
    assert page.locator("#expanded").evaluate("v=>v.paused")
    assert "click" in page.evaluate("window.playerInputs")
    page.mouse.move(30, 100)
    # React-style replacement while the viewport-sized viewer is still open.
    page.evaluate("""() => {
      const old=document.querySelector('#expanded'), next=old.cloneNode();
      next.removeAttribute('style');next.muted=true;old.replaceWith(next);return next.play();
    }""")
    page.wait_for_function("document.querySelector('#expanded').style.objectFit === 'fill'")
    page.evaluate("document.querySelector('#viewer').remove()")
    frame.wait_for(state="detached")
    page.close()


def main():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT / "tests"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with TemporaryDirectory() as profile, sync_playwright() as pw:
                extension = ROOT / "Wideframe"
                context = pw.chromium.launch_persistent_context(
                    profile, channel="chromium", headless=True,
                    args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
                )
                try:
                    test_x_viewer(context)
                    test_image_fullscreen(context)
                    exercise(context, f"http://127.0.0.1:{server.server_port}/player.html")
                finally:
                    context.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
