const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../Wideframe/player.js'),'utf8');
const helpers=source.slice(source.indexOf('  function rememberSiteStyles(){'),source.indexOf('  const isX='));
const values=new Map([['width',['600px','']],['height',['340px','']]]);
const style={
 getPropertyValue:k=>values.get(k)?.[0]||'',getPropertyPriority:k=>values.get(k)?.[1]||'',
 setProperty:(k,v,p='')=>values.set(k,[v,p]),removeProperty:k=>values.delete(k)
};
const player={clientWidth:3440,clientHeight:1440,getBoundingClientRect:()=>({left:0,top:0})};
const video={style,isConnected:true,videoWidth:1920,videoHeight:1080,closest:()=>player,
 getBoundingClientRect:()=>({left:0,top:0,width:600,height:340})};
const context=vm.createContext({v:video,restores:new Map(),appliedStyles:new Map(),lastRect:null,
 surface:null,svg:null,bars:{},candidate:'',votes:0,blocked:false,lastSample:0,probe:{},
 s:{enabled:false},window:{dispatchEvent:()=>{}},Event:class {},
 document:{fullscreenElement:{contains:()=>true}},getComputedStyle:()=>({position:'absolute'})});
vm.runInContext(helpers,context);
vm.runInContext("styled('width','3440px')",context);
// The host player changes its own inline layout while framing is enabled.
style.setProperty('width','2560px');
vm.runInContext("styled('width','3440px');clear()",context);
assert.equal(style.getPropertyValue('width'),'2560px','Original restores the newest site width');
assert.equal(style.getPropertyPriority('width'),'','Original releases extension priority');
vm.runInContext('refreshOriginalLayout()',context);
assert.equal(style.width,'2560px','fullscreen Original uses native proportional width');
assert.equal(style.height,'1440px');
assert.equal(style.left,'440px','fullscreen Original is horizontally centered');
assert.equal(style.top,'0px');
console.log('PASS: latest host layout restoration and fullscreen Original sizing/centering');
