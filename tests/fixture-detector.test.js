// Decode the exact committed media, not idealized pixel fixtures.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const c=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../Wideframe/effects.js'),'utf8')+';globalThis.detect=measureBars;globalThis.pictureInCrop=pictureInCrop;',c);
for(const seconds of [.5,1,1.5]){
 const result=spawnSync('ffmpeg',['-v','error','-ss',String(seconds),'-i',path.join(__dirname,'dark-scene.webm'),'-frames:v','1','-vf','scale=120:68','-pix_fmt','rgba','-f','rawvideo','pipe:1']);
 assert.equal(result.status,0,String(result.stderr));
 assert.equal(result.stdout.length,120*68*4);
 const bars=c.detect(result.stdout,120,68);
 assert.ok(bars && bars.y>0 && bars.y<.2,`replacement fixture at ${seconds}s must retain a valid letterbox detection`);
}
console.log('PASS: actual replacement video frames retain detectable encoded black bars');

const dark=spawnSync('ffmpeg',['-v','error','-ss','5.5','-i',path.join(__dirname,'dark-scene.webm'),'-frames:v','1','-vf','scale=120:68','-pix_fmt','rgba','-f','rawvideo','pipe:1']);
assert.equal(dark.status,0,String(dark.stderr));
assert.equal(c.pictureInCrop(dark.stdout,120,68,10/68),false,'actual dark-scene frame must not release the confirmed bright-scene crop');
console.log('PASS: decoded dark-scene frame preserves its confirmed crop');
