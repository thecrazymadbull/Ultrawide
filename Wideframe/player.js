(()=>{
  const site='site:'+location.hostname;
  let s={...defaults},v=null,restores=new Map(),surface,svg,sharpNode,toneNode;
  let bars={x:0,y:0},candidate='',votes=0,blocked=false,tint='86,121,190',status='Ready',source='';
  let lastSample=0,dirty=false,lastChoice=0;
  const probe=document.createElement('canvas');probe.width=120;probe.height=68;
  const pixels=probe.getContext('2d',{willReadFrequently:true});
  const filterId='wideframe-'+crypto.getRandomValues(new Uint32Array(1))[0];
  function styled(key,val){
    if(!restores.has(key))restores.set(key,[v.style.getPropertyValue(key),v.style.getPropertyPriority(key)]);
    if(v.style.getPropertyValue(key)!==val||v.style.getPropertyPriority(key)!=='important')v.style.setProperty(key,val,'important');
  }
  function clear(){
    surface?.stop();surface=null;svg?.remove();svg=null;
    if(v)for(const [k,[val,p]] of restores)val?v.style.setProperty(k,val,p):v.style.removeProperty(k);
    restores.clear();bars={x:0,y:0};candidate='';votes=0;blocked=false;lastSample=0;probe.width=120;
  }
  function choose(){
    const all=[...document.querySelectorAll('video')];
    const videos=all.map(video=>{
      const b=video.getBoundingClientRect();
      const area=Math.max(0,Math.min(innerWidth,b.right)-Math.max(0,b.left))*Math.max(0,Math.min(innerHeight,b.bottom)-Math.max(0,b.top));
      return {video,score:area*(video.paused?1:2)};
    }).sort((a,b)=>b.score-a.score);
    return videos[0]?.score?videos[0]:null;
  }
  function filter(){
    if(!svg){
      const ns='http://www.w3.org/2000/svg';
      const el=name=>document.createElementNS(ns,name);
      svg=el('svg');svg.style.cssText='position:absolute;width:0;height:0;pointer-events:none';
      const defs=el('defs'),f=el('filter');f.id=filterId;f.setAttribute('color-interpolation-filters','sRGB');
      sharpNode=el('feConvolveMatrix');sharpNode.setAttribute('order','3');sharpNode.setAttribute('preserveAlpha','true');
      f.append(sharpNode);const tone=el('feComponentTransfer');toneNode=['R','G','B'].map(channel=>{
        const n=el('feFunc'+channel);n.setAttribute('type','table');tone.append(n);return n;
      });f.append(tone);defs.append(f);svg.append(defs);(v.parentElement||document.body).append(svg);
    }
    const a=s.sharp/160;
    sharpNode.setAttribute('kernelMatrix',[0,-a,0,-a,1+4*a,-a,0,-a,0].join(' '));
    for(const n of toneNode)n.setAttribute('tableValues',[0,.25,.5+s.highlights*.0005,.75+s.highlights*.0012,1].join(' '));
    return 'brightness('+s.brightness+'%) contrast('+s.contrast+'%) saturate('+(100+s.vibrance)+'%)'+(s.sharp||s.highlights?' url(#'+filterId+')':'');
  }
  function sample(){
    if(blocked||v.readyState<2)return;
    if(v.mediaKeys){blocked=true;return;}
    try{
      pixels.drawImage(v,0,0,120,68);
      const data=pixels.getImageData(0,0,120,68).data;
      const next=measureBars(data,120,68);
      if(next&&(s.mode==='auto'||s.mode==='fill')){
        const key=next.x+','+next.y;
        votes=key===candidate?votes+1:1;candidate=key;
        if(votes>=3)bars=next;
      }
      if(s.glow){
        let rgb=[0,0,0],n=0;
        for(let i=0;i<data.length;i+=52)if(Math.max(...data.slice(i,i+3))>32){for(let j=0;j<3;j++)rgb[j]+=data[i+j];n++;}
        if(n)tint=rgb.map(a=>Math.round(a/n)).join(',');
      }
    }catch{blocked=true;}
  }
  function update(force=false){
    if(!s.enabled)return;
    if(force||performance.now()-lastChoice>900||!v?.isConnected){
      const next=choose()?.video??null;
      if(v!==next||source!==next?.currentSrc){clear();v=next;source=v?.currentSrc;}
      lastChoice=performance.now();
    }
    if(!v||!v.videoWidth)return;
    const player=v.closest('#movie_player,.html5-video-player');
    if(player&&getComputedStyle(v).position==='absolute'){
      styled('width',player.clientWidth+'px');styled('height',player.clientHeight+'px');styled('left','0px');styled('top','0px');
    }
    const r=v.getBoundingClientRect();if(!r.width||!r.height)return;
    const detect=s.mode==='auto'||s.mode==='fill';
    const processing=detect||s.glow||s.mode==='elastic'||s.smooth;
    if(processing&&performance.now()-lastSample>450){sample();lastSample=performance.now();}
    const rect=framing(v,r.width,r.height,s,detect&&!blocked?bars:{x:0,y:0});
    const pct=(a,b)=>Math.max(0,100*a/b)+'%';
    const inset=[pct(rect.y,v.videoHeight),pct(v.videoWidth-rect.w-rect.x,v.videoWidth),pct(v.videoHeight-rect.h-rect.y,v.videoHeight),pct(rect.x,v.videoWidth)];
    styled('object-view-box','inset('+inset.join(' ')+')');
    styled('object-fit',['stretch','elastic'].includes(s.mode)?'fill':'contain');
    styled('object-position','center');const grade=filter();styled('filter',grade);
    styled('box-shadow',s.glow?'0 0 '+(12+s.glow*.8)+'px '+s.glow*.18+'px rgba('+tint+','+s.glow/100+')':'none');
    const wantsSurface=s.mode==='elastic'||s.smooth;
    const canDraw=!blocked&&!v.mediaKeys&&document.fullscreenElement!==v&&v.requestVideoFrameCallback;
    if(wantsSurface&&canDraw){
      if(!surface){surface=new FrameSurface(v);surface.start();}
      surface.rect=rect;surface.s=s;surface.canvas.style.filter=grade;
      surface.canvas.style.zIndex=getComputedStyle(v).zIndex;
      // Keep built-in controls accessible while the pointer is over a native player.
      surface.canvas.hidden=v.controls&&v.matches(':hover');
    }else if(surface){surface.stop();surface=null;}
    status=blocked?'Frame access restricted · manual framing available':wantsSurface&&!canDraw?'Native fullscreen · basic framing active':s.mode==='auto'?(bars.x||bars.y?'Encoded bars detected and cropped':'Full picture · scanning for encoded bars'):'Framing active';
  }
  let switcher=null,menu=null,hideTimer;
  function syncMenu(){
    if(!menu)return;
    const mode=s.enabled?s.mode:'original';
    menu.value=['original','auto','fill'].includes(mode)?mode:'custom';
  }
  function reveal(){
    if(!switcher)return;
    switcher.style.opacity='1';
    switcher.style.pointerEvents='auto';
    clearTimeout(hideTimer);
    hideTimer=setTimeout(()=>{
      if(!switcher||switcher.matches(':hover')||switcher.shadowRoot.activeElement)return;
      switcher.style.opacity='0';switcher.style.pointerEvents='none';
    },2500);
  }
  function fullscreenControls(){
    document.removeEventListener('pointermove',reveal,true);
    clearTimeout(hideTimer);switcher?.remove();switcher=null;menu=null;
    const fs=document.fullscreenElement;
    if(!fs||!(fs.matches('video')||fs.querySelector('video')))return;
    switcher=document.createElement('div');
    switcher.setAttribute('popover','manual');
    switcher.style.cssText='position:fixed!important;inset:16px 16px auto auto!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;z-index:2147483647;color-scheme:dark';
    const ui=switcher.attachShadow({mode:'open'});
    menu=document.createElement('select');
    menu.setAttribute('aria-label','Wideframe framing');
    menu.style.cssText='font:600 13px system-ui;background:#19241f;color:#e2f6e8;border:1px solid #708579;border-radius:8px;padding:8px;cursor:pointer';
    for(const [value,label] of [['original','Original'],['auto','Remove bars only'],['fill','Fill screen'],['custom','Custom framing']]){
      const option=new Option(label,value);option.disabled=value==='custom';menu.add(option);
    }
    menu.onchange=()=>{
      const value=menu.value;
      const next=value==='original'?{...s,enabled:false}:{...s,enabled:true,mode:value,zoom:100,x:0,y:0};
      write(next).catch(()=>{status='Could not save site settings';});
    };
    menu.onfocus=reveal;menu.onblur=reveal;menu.onpointerleave=reveal;
    for(const event of ['click','pointerdown','pointerup'])menu.addEventListener(event,e=>e.stopPropagation());
    ui.append(menu);(fs.matches('video')?document.body:fs).append(switcher);
    switcher.showPopover();syncMenu();reveal();
    document.addEventListener('pointermove',reveal,true);
  }
  function apply(next){
    clear();s={...defaults,...next};status=s.enabled?'Looking for video':'Original picture';syncMenu();update(true);
  }
  const ready=chrome.storage.sync.get(site).then(data=>{if(!dirty)apply(data[site]||{});});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='sync'&&changes[site])apply(changes[site].newValue||{});});
  async function write(next){
    dirty=true;apply(next);await chrome.storage.sync.set({[site]:s});
  }
  globalThis.wideframeInfo=()=>{
    const hit=choose();return hit?{score:hit.score,site:location.hostname||'Local file',settings:s,status}:null;
  };
  chrome.runtime.onMessage.addListener((msg,_,reply)=>{
    if(msg.wideframe==='save'){ready.then(()=>write(msg.settings)).then(()=>reply({ok:true}),e=>reply({error:e.message}));return true;}
    if(msg.wideframe==='status'){reply(globalThis.wideframeInfo());}
  });
  document.addEventListener('keydown',e=>{
    if(e.altKey&&e.shiftKey&&e.code==='KeyZ'&&!e.repeat&&!e.target?.closest?.('input,textarea,[contenteditable=true]')&&choose()){
      e.preventDefault();write({...s,enabled:!s.enabled}).catch(()=>{status='Could not save site settings';});
    }
  },true);
  setInterval(()=>{if(!document.hidden)update();},300);
  document.addEventListener('fullscreenchange',()=>{update(true);fullscreenControls();});
})();
