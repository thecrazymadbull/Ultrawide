const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../Wideframe/player.js'),'utf8');
const helper=source.slice(source.indexOf('  function viewerVideos('),source.indexOf('  function choose('));
const root={};
const video={videoWidth:1920,getBoundingClientRect:()=>({left:0,top:0,width:800,height:450})};
const photo={matches:()=>false,closest:()=>null};
const videoHit={matches:()=>false,closest:()=>({contains:v=>v===video})};
let hit=videoHit;
const c=vm.createContext({isX:true,location:{pathname:'/user/status/123/video/1'},
 document:{fullscreenElement:root,elementsFromPoint:()=>[hit]},
 videosIn:()=>[video],getComputedStyle:()=>({visibility:'visible',display:'block'}),
 innerWidth:800,innerHeight:450,switcher:null});
vm.runInContext(helper,c);
assert.equal(vm.runInContext('viewerRoot()',c),root,'visible foreground video has a menu');
hit=photo;
assert.equal(vm.runInContext('viewerRoot()',c),null,'occluded feed video cannot create a menu over an image');
hit=videoHit;c.location.pathname='/user/status/123/photo/1';
assert.equal(vm.runInContext('viewerRoot()',c),null,'photo route never inherits a background video menu');
console.log('PASS: X foreground video accepted, photo and obscured video viewers rejected');
