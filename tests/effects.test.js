const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(new URL('../Wideframe/effects.js', `file://${__filename}`), 'utf8');
const context = vm.createContext({ document: { hidden: false } });
vm.runInContext(`${source}\nglobalThis.api={pictureInCrop,measureBars,framing,renderSize,RenderBudget,elasticPoint,subtitleInBar};`, context);
const { pictureInCrop, measureBars, framing, renderSize, RenderBudget, elasticPoint, subtitleInBar } = context.api;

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

function scene(left,top,right,bottom){
  const data=new Uint8ClampedArray(120*68*4);
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=(y*120+x)*4;data[i]=255;data[i+1]=165;data[i+3]=255;
  }
  return data;
}
assert.equal(measureBars(scene(48,27,72,41),120,68).y,0,'small centered opening logo must not trigger crop');
assert.equal(measureBars(scene(18,23,102,45),120,68).y,0,'large black opening margins must not trigger crop');
const letterbox=measureBars(scene(0,9,120,59),120,68);
assert.ok(letterbox && letterbox.y>0 && letterbox.y<.2,'normal movie letterbox remains detectable');
const full=measureBars(scene(0,0,120,68),120,68);
assert.equal(full.y,0,'full frame stays uncropped after logo intro');
console.log('PASS: logo intros rejected, normal letterbox accepted, full frame preserved');

// Sparse highlights in otherwise dark top/bottom scenery are real content.
const city=scene(0,9,120,59);
for(let y=0;y<9;y++)for(let x of [8,31,64,103]){
 for(const row of [y,67-y]){const i=(row*120+x)*4;city[i]=80;city[i+1]=40;}
}
assert.equal(measureBars(city,120,68).y,0,'sparse skyline highlights prevent false letterboxing');
const darkPicture=scene(0,0,120,68);
for(let y=0;y<68;y++)for(let x=0;x<120;x++){
 const i=(y*120+x)*4;
 if(y<9 || y>=59){darkPicture[i]=4+(x%15);darkPicture[i+1]=4;darkPicture[i+2]=4;}
}
assert.equal(measureBars(darkPicture,120,68).y,0,'textured dark scenery is not a uniform bar');
assert.equal(pictureInCrop(scene(0,0,120,68),120,68,.12),true,'new picture detail releases an old crop');
assert.equal(pictureInCrop(scene(0,9,120,59),120,68,.12),false,'true letterbox keeps its lock');
assert.equal(pictureInCrop(new Uint8ClampedArray(120*68*4),120,68,.12),false,'darkness cannot change the lock');
console.log('PASS: dark scenery and sparse highlights preserved; old crop released only by visible detail');

// Real dark movie: border-adjacent picture rows are dim, while detail is
// spread across the interior. The old 75%-bright-boundary rule rejected it.
const dimMovie=new Uint8ClampedArray(120*68*4);
for(let y=9;y<59;y++)for(let x=0;x<120;x++){
 const i=(y*120+x)*4;
 const detail=y>22 && y<44 && x%15<4;
 dimMovie[i]=detail?110:20;dimMovie[i+1]=detail?80:15;dimMovie[i+2]=10;
}
assert.ok(measureBars(dimMovie,120,68)?.y>0,'dark movie with real encoded bars must be cropped');
// A few low-level codec outliers cannot defeat otherwise uniform black bands.
for(let y=0;y<9;y++)for(const row of [y,67-y])dimMovie[(row*120+44)*4]=22;
assert.ok(measureBars(dimMovie,120,68)?.y>0,'minor bar compression noise must be tolerated');
console.log('PASS: dark movie letterbox and codec-noisy bars detected without a bright border');
