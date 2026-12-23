const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../Wideframe/player.js'),'utf8');
const sample=source.slice(source.indexOf('  function sample('),source.indexOf('  function update('));
const v={readyState:4,currentTime:0,seeking:false,currentSrc:'test',srcObject:null};
const locks=new WeakMap();let conflict=false;
const c=vm.createContext({v,blocked:false,pixels:{drawImage:()=>{},getImageData:()=>({data:[]})},
 measureBars:()=>({x:0,y:.1}),pictureInCrop:()=>conflict,subtitleInBar:()=>false,
 s:{mode:'auto',subtitles:false,glow:0},cropLocks:locks,votes:0,candidate:'',lastVoteTime:null,bars:{x:0,y:0}});
vm.runInContext(sample,c);
for(let i=0;i<10;i++)vm.runInContext('sample(true,false,false)',c);
assert.equal(locks.has(v),false,'a paused frame cannot confirm its own crop repeatedly');
v.currentTime=.5;vm.runInContext('sample(true,false,false)',c);
v.currentTime=1;vm.runInContext('sample(true,false,false)',c);
assert.equal(locks.get(v).bars.y,.1,'distinct agreeing frames confirm a crop');
for(let i=0;i<5;i++){v.currentTime++;vm.runInContext('sample(false,false,true)',c);}
assert.equal(locks.get(v).bars.y,.1,'darkness keeps the crop fixed');
conflict=true;
for(let i=0;i<3;i++){v.currentTime++;vm.runInContext('sample(false,false,true)',c);}
assert.equal(locks.get(v).bars.y,0,'visible picture in the crop releases the lock');
console.log('PASS: paused-frame confidence, fixed dark-scene crop, visible-content crop release');
