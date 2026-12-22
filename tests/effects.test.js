const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(new URL('../Wideframe/effects.js', `file://${__filename}`), 'utf8');
const context = vm.createContext({ document: { hidden: false } });
vm.runInContext(`${source}\nglobalThis.api={framing,renderSize,RenderBudget,elasticPoint,subtitleInBar};`, context);
const { framing, renderSize, RenderBudget, elasticPoint, subtitleInBar } = context.api;

function close(actual, expected, epsilon = 0.000001) {
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} != ${expected}`);
}

const [wideW, wideH] = renderSize(7680, 2160, 3840);
assert.deepEqual([wideW, wideH], [3840, 1080]);
const [portraitW, portraitH] = renderSize(1080, 1920, 3840);
assert.deepEqual([portraitW, portraitH], [1080, 1920]);

const budget = new RenderBudget();
const video = { paused: false, seeking: false, getVideoPlaybackQuality: () => quality };
let quality = { totalVideoFrames: 0, droppedVideoFrames: 0 };
budget.sample(video, 0, 'auto');
quality = { totalVideoFrames: 100, droppedVideoFrames: 8 };
budget.sample(video, 3000, 'auto');
assert.equal(budget.limit, 2560, 'poor playback lowers the render budget');
budget.sample(video, 4000, 'eco');
assert.equal(budget.limit, 1920, 'Performance mode selects 1080p budget');
budget.sample(video, 5000, 'high');
assert.equal(budget.limit, 3840, 'High mode selects 4K budget');

close(elasticPoint(0, 1), 0);
close(elasticPoint(0.5, 1), 0.5);
close(elasticPoint(1, 1), 1);
let previous = -1;
for (let i = 0; i <= 1000; i++) {
  const mapped = elasticPoint(i / 1000, 0.68);
  assert.ok(mapped >= previous, 'elastic mapping must not fold or reverse pixels');
  previous = mapped;
}
close(elasticPoint(0.5, 0.68), 0.5);

const w = 120, h = 68;
const pixels = new Uint8ClampedArray(w * h * 4);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = (y * w + x) * 4;
  const text = y > 62 && [15, 25, 36, 48, 60, 70, 83, 94].some(start => x >= start && x < start + 4);
  pixels[i] = pixels[i + 1] = pixels[i + 2] = text ? 255 : 0;
  pixels[i + 3] = 255;
}
assert.equal(subtitleInBar(pixels, w, h, 0.1), true, 'detects multiple bright subtitle strokes in the lower bar');
assert.equal(subtitleInBar(pixels, w, h, 0), false, 'does not scan when there is no lower bar');

console.log('PASS: adaptive render size, elastic mapping, and subtitle bar detection');

// A dark scene may resemble side bars and old settings may contain zoom.
// Auto must still retain both side markers and the full source width.
const auto = framing({videoWidth:1920,videoHeight:1080},3440,1440,
  {mode:'auto',zoom:180,x:70,y:-40},{x:0.15,y:0.1});
assert.equal(auto.x,0);
assert.equal(auto.w,1920);
assert.equal(auto.y,108);
assert.equal(auto.h,864);
console.log('PASS: Remove bars only preserves full width despite side detections and saved zoom');
