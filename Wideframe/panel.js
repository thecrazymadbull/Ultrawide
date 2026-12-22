const $=id=>document.getElementById(id);
let s={...defaults},tabId,frameId,profiles={},queue=Promise.resolve(),pending=null,timer,noticeUntil=0;
const ranges=[
 ['geometry','elastic','Elastic strength',0,100,'%'],['geometry','zoom','Zoom',100,300,'%'],['geometry','x','Pan horizontally',-100,100,'%'],['geometry','y','Pan vertically',-100,100,'%'],
 ['grading','brightness','Brightness',50,150,'%'],['grading','contrast','Contrast',50,150,'%'],['grading','vibrance','Color intensity',-70,100,'%'],['grading','highlights','Highlight lift',0,100,'%'],['grading','sharp','Sharpness',0,100,'%'],['grading','glow','Ambient light',0,100,'%']
];
function notice(message){$('status').textContent=message;noticeUntil=Date.now()+2500;}
function display(){
  for(const [_,key,,,,unit] of ranges){$(key).value=s[key];$(key+'Value').value=s[key]+unit;}
  for(const key of ['mode','ratio','quality'])$(key).value=s[key];
  for(const key of ['enabled','smooth','subtitles'])$(key).checked=s[key];
  $('elastic').closest('label').hidden=s.mode!=='elastic';
  $('autoTools').hidden=s.mode!=='auto';
  $('rescan').disabled=!s.enabled;
  $('ratioBox').hidden=s.mode!=='ratio';
}
function send(settings){
  queue=queue.then(async()=>{
    const r=await chrome.tabs.sendMessage(tabId,{wideframe:'save',settings},{frameId});
    if(!r?.ok)throw Error(r?.error||'Video player disconnected');
  }).catch(e=>notice(e.message));
}
function change(updates,enable=true){
  s={...s,...(enable?{enabled:true}:{}),...updates};display();
  pending={...s};clearTimeout(timer);timer=setTimeout(flush,90);
}
function flush(){if(pending){send(pending);pending=null;}}
window.addEventListener('pagehide',flush);
for(const [group,key,title,min,max,unit] of ranges){
  const label=document.createElement('label');label.className='slider';
  label.innerHTML='<span>'+title+'<output id="'+key+'Value"></output></span><input type="range" id="'+key+'" min="'+min+'" max="'+max+'">';
  $(group).append(label);$(key).oninput=()=>change({[key]:Number($(key).value)});
  $(key).onchange=flush;
}
for(const key of ['enabled','smooth','subtitles'])$(key).onchange=()=>{change({[key]:$(key).checked},key!=='enabled');flush();};
for(const key of ['mode','ratio','quality'])$(key).onchange=()=>{
  change({[key]:key==='ratio'?Number($(key).value):$(key).value},key!=='quality');flush();
};
$('rescan').onclick=async()=>{
  flush();await queue;
  try{
    await chrome.tabs.sendMessage(tabId,{wideframe:'rescan'},{frameId});
    notice('Scanning this video again');
  }catch{notice('Reopen Wideframe on the playing video');}
};
$('reset').onclick=()=>{change(defaults,false);flush();};
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>{
  for(const section of document.querySelectorAll('section'))section.hidden=section.id!==b.dataset.tab;
  for(const tab of document.querySelectorAll('nav button'))tab.classList.toggle('current',tab===b);
};
function profileButton(parent,name,settings){
  const b=document.createElement('button');b.textContent=name;b.onclick=()=>{change({...defaults,...settings,enabled:true});flush();notice('Applied '+name);};$(parent).append(b);
}
for(const [name,preset] of Object.entries(presets))profileButton('looks',name,preset);
function listSaved(){$('custom').replaceChildren();for(const [name,data] of Object.entries(profiles))profileButton('custom',name,data);}
$('save').onclick=async()=>{
  const name=$('name').value.trim();if(!name){$('name').focus();return;}
  const next={...profiles,[name]:{...s}};
  try{await chrome.storage.sync.set({profiles:next});profiles=next;listSaved();$('name').value='';notice('Saved '+name);}
  catch{notice('Profile storage is full or unavailable');}
};
async function init(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});tabId=tab.id;
  const frames=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:()=>globalThis.wideframeInfo?.()??null});
  const best=frames.filter(f=>f.result).sort((a,b)=>b.result.score-a.result.score)[0];
  if(!best)throw Error('Open a video, refresh its page, then reopen Wideframe.');
  frameId=best.frameId;s=best.result.settings;$('site').textContent=best.result.site;$('status').textContent=best.result.status;
  const preferences=await chrome.storage.sync.get(['profiles','transitionSpeed']);
  $('speed').value=preferences.transitionSpeed||'smooth';
  $('speed').onchange=()=>chrome.storage.sync.set({transitionSpeed:$('speed').value}).catch(e=>notice(e.message));
  profiles=preferences.profiles||{};listSaved();display();
  setInterval(async()=>{
    try{const info=await chrome.tabs.sendMessage(tabId,{wideframe:'status'},{frameId});
      if(info&&Date.now()>noticeUntil)$('status').textContent=info.status;
    }catch{notice('Player changed · reopen Wideframe');}
  },750);
}
display();init().catch(e=>{
  $('site').textContent='No accessible video';$('status').textContent=e.message.startsWith('Open a video')?e.message:'Open a regular video page and refresh it.';
  document.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
});
