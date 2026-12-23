(()=>{
  if(window.frameElement?.hasAttribute('data-wideframe-controls'))return;
  const site='site:'+location.hostname;
  let s={...defaults},v=null,restores=new Map(),appliedStyles=new Map(),surface,svg,sharpNode,toneNode;
  let bars={x:0,y:0},candidate='',votes=0,lastVoteTime=null,blocked=false,tint='86,121,190',status='Ready',source='';
  const cropLocks=new WeakMap();
  function newMedia(event){
    cropLocks.delete(event.target);
    if(event.target===v){
      // Old frame surfaces and transitions belong to the old source, even
      // when the site reuses the same video element for the next clip.
      clear();source='';
    }
  }
  document.addEventListener('loadstart',newMedia,true);
  document.addEventListener('emptied',newMedia,true);
  let lastRect, transition, compareSettings=null, speed='smooth';
  const durations={quick:300,smooth:720,off:0};
  let lastSample=0,dirty=false,lastChoice=0;
  const probe=document.createElement('canvas');probe.width=120;probe.height=68;
  const pixels=probe.getContext('2d',{willReadFrequently:true});
  const filterId='wideframe-'+crypto.getRandomValues(new Uint32Array(1))[0];
  function rememberSiteStyles(){
    if(!v)return;
    for(const [key,ours] of appliedStyles){
      const value=v.style.getPropertyValue(key),priority=v.style.getPropertyPriority(key);
      if(value!==ours || priority!=='important')restores.set(key,[value,priority]);
    }
  }
  function styled(key,val){
    rememberSiteStyles();
    if(!restores.has(key))restores.set(key,[v.style.getPropertyValue(key),v.style.getPropertyPriority(key)]);
    if(v.style.getPropertyValue(key)!==val||v.style.getPropertyPriority(key)!=='important')v.style.setProperty(key,val,'important');
    // CSSOM serializes equivalent values differently (four inset edges can
    // become two). Track the browser's stored value, never our input string,
    // or the next update mistakes our own crop for a new site-owned style.
    appliedStyles.set(key,v.style.getPropertyValue(key));
  }
  function clear(){
    transition?.stop();transition=null;
    v?.removeAttribute('data-wideframe-crop-state');
    lastRect=null;
    surface?.stop();surface=null;svg?.remove();svg=null;
    rememberSiteStyles();
    if(v)for(const [k,[val,p]] of restores)val?v.style.setProperty(k,val,p):v.style.removeProperty(k);
    restores.clear();appliedStyles.clear();bars={x:0,y:0};candidate='';votes=0;lastVoteTime=null;blocked=false;lastSample=0;probe.width=120;
  }
  function refreshOriginalLayout(){
    if(s.enabled || !v?.isConnected)return;
    // Ask responsive players to recompute their native layout after relinquishing
    // our overrides. YouTube may have cached its pre-fullscreen inline geometry.
    window.dispatchEvent(new Event('resize'));
    const player=v.closest('#movie_player,.html5-video-player');
    const fs=document.fullscreenElement;
    if(!player || !fs?.contains(player) || getComputedStyle(v).position!=='absolute')return;
    const scale=Math.min(player.clientWidth/v.videoWidth,player.clientHeight/v.videoHeight);
    if(!Number.isFinite(scale) || scale<=0)return;
    const width=v.videoWidth*scale,height=v.videoHeight*scale;
    const left=(player.clientWidth-width)/2,top=(player.clientHeight-height)/2;
    const box=v.getBoundingClientRect(),parent=player.getBoundingClientRect();
    if(Math.abs(box.width-width)>2 || Math.abs(box.height-height)>2 ||
       Math.abs(box.left-parent.left-left)>2 || Math.abs(box.top-parent.top-top)>2){
      // Use the current fullscreen player, never the dimensions from when the
      // extension was first enabled. These are the site's native contain bounds.
      Object.assign(v.style,{width:width+'px',height:height+'px',left:left+'px',top:top+'px'});
    }
  }
  const isX=/(^|\.)(x|twitter)\.com$/.test(location.hostname);
  let viewer=null;
  function coversViewport(node){
    const r=node.getBoundingClientRect();
    return r.left<=innerWidth*.08 && r.right>=innerWidth*.92 &&
      r.top<=innerHeight*.08 && r.bottom>=innerHeight*.92;
  }
  function videosIn(root){
    if(root.matches?.('video'))return [root];
    return Array.from(root.querySelectorAll('video')).concat(
      root.shadowRoot ? Array.from(root.shadowRoot.querySelectorAll('video')) : []);
  }
  function viewerVideos(root){
    return videosIn(root).filter(video=>{
      const r=video.getBoundingClientRect(),style=getComputedStyle(video);
      if(!video.videoWidth || r.width<80 || r.height<45 || style.visibility==='hidden' || style.display==='none')return false;
      // Descendants in an obscured feed or another carousel slide do not make
      // the foreground image viewer a video viewer.
      for(const [u,t] of [[.5,.5],[.3,.4],[.7,.6]]){
        const x=Math.max(0,Math.min(innerWidth-1,r.left+r.width*u));
        const y=Math.max(0,Math.min(innerHeight-1,r.top+r.height*t));
        const hit=document.elementsFromPoint(x,y).find(el=>el!==switcher &&
          !el.matches('canvas[aria-hidden="true"]'));
        if(hit===video || hit?.closest('[data-testid="videoPlayer"],[data-testid="videoComponent"]')?.contains(video))return true;
      }
      return false;
    });
  }
  function viewerRoot(){
    if(isX && /\/photo\/\d+(?:\/|$)/.test(location.pathname))return null;
    const fs=document.fullscreenElement;
    if(fs)return (isX?viewerVideos(fs):videosIn(fs)).length?fs:null;
    if(!isX)return null;
    // X can open a viewport-sized media viewer without a Fullscreen API event.
    // Walk from the foreground content so a feed video behind it cannot win.
    const stack=document.elementsFromPoint(innerWidth/2,innerHeight/2);
    const checked=new Set();
    for(const hit of stack){
      for(let el=hit;el && el!==document.body && !checked.has(el);el=el.parentElement){
        checked.add(el);
        // A mode can expand the video to position:fixed inside its viewer.
        // Only site-owned positioning may identify the viewer itself.
        if(el===v && restores.has('position'))continue;
        const modal=el.matches('[role="dialog"],[aria-modal="true"],dialog[open]');
        if(!modal && getComputedStyle(el).position!=='fixed')continue;
        if(coversViewport(el)){
          if(viewerVideos(el).length)return el;
          if(modal)return null;
        }
      }
    }
    // Some media routes use an ordinary layout container instead of a dialog.
    if(/\/(?:i\/videos?|status\/\d+\/video)(?:\/|$)/.test(location.pathname)){
      for(const hit of stack){
        const wrapper=hit.closest('[data-testid="videoPlayer"],[data-testid="videoComponent"]');
        if(wrapper&&viewerVideos(wrapper).length)return wrapper;
        if(hit.matches('video'))return hit;
      }
    }
    return null;
  }
  function choose(){
    const root=document.fullscreenElement || (viewer?.isConnected && viewer) || document;
    const videos=videosIn(root).map(video=>{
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
  function rescan(){
    if(!v || !s.enabled || s.mode!=='auto')return;
    cropLocks.delete(v);
    votes=0;lastVoteTime=null;candidate='';lastSample=0;
    status='Scanning this video again';
    update(true);
  }
  function sample(detectBars,checkText,verifyLock){
    if(blocked||v.readyState<2)return;
    if(v.mediaKeys){blocked=true;return;}
    try{
      pixels.drawImage(v,0,0,120,68);
      const data=pixels.getImageData(0,0,120,68).data;
      if(verifyLock){
        const lock=cropLocks.get(v);
        if(lock && lock.checkedTime!==v.currentTime){
          lock.checkedTime=v.currentTime;
          lock.conflicts=pictureInCrop(data,120,68,lock.bars.y)?(lock.conflicts||0)+1:0;
          if(lock.conflicts>=3){
            // Return to the complete image and keep it there for this source.
            lock.bars={x:0,y:0};bars=lock.bars;lock.protect=false;
          }
        }
      }
      if(detectBars && !v.seeking && (lastVoteTime===null || Math.abs(v.currentTime-lastVoteTime)>=.25)){
        lastVoteTime=v.currentTime;
        let next=measureBars(data,120,68);
        if(next && s.mode==='auto')next={x:0,y:next.y};
        // An ambiguous dark frame contributes no evidence. It must not erase
        // already observed matching borders from other playback positions.
        if(next){
          if(votes && candidate){
            const old=candidate.split(',').map(Number);
            if(Math.abs(next.y-old[1])<=1/68 && next.y>0 && old[1]>0)
              next={x:0,y:Math.min(next.y,old[1])};
          }
          const key=next.x+','+next.y;
          votes=key===candidate?votes+1:1;candidate=key;
          if(votes>=3){
            bars=next;
            if(s.mode==='auto'&&(next.x||next.y))
              cropLocks.set(v,{src:v.currentSrc,stream:v.srcObject,bars:next});
          }
        }
      }
      if(checkText && subtitleInBar(data,120,68,bars.y)){
        // Keep the extra space once detected so the picture never pumps between lines.
        cropLocks.get(v).protect=true;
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
    if(force||performance.now()-lastChoice>900||!v?.isConnected||source!==v.currentSrc){
      const next=choose()?.video??null;
      if(v!==next||source!==next?.currentSrc){clear();v=next;source=v?.currentSrc;}
      lastChoice=performance.now();
    }
    if(!v||!v.videoWidth)return;
    const player=v.closest('#movie_player,.html5-video-player');
    if(isX && viewer && viewer!==v && viewer.contains(v) && coversViewport(viewer)){
      // Fit modes are measured against the expanded viewer even when the
      // site's intrinsic video box is narrower than the surrounding player.
      styled('position','fixed');styled('left','0px');styled('top','0px');
      styled('width',innerWidth+'px');styled('height',innerHeight+'px');
      styled('max-width','none');styled('max-height','none');
    }else if(player&&getComputedStyle(v).position==='absolute'){
      styled('width',player.clientWidth+'px');styled('height',player.clientHeight+'px');styled('left','0px');styled('top','0px');
    }
    const r=v.getBoundingClientRect();if(!r.width||!r.height)return;
    const detect=s.mode==='auto'||s.mode==='fill';
    const beforeBars=bars, previousRect=lastRect;
    let lock=s.mode==='auto'?cropLocks.get(v):null;
    if(lock && (lock.src!==v.currentSrc || lock.stream!==v.srcObject)){
      cropLocks.delete(v);lock=null;bars={x:0,y:0};candidate='';votes=0;
    }
    if(lock)bars=lock.bars;
    const detectBars=detect&&!lock;
    const verifyLock=lock?.bars.y>0;
    const checkText=s.subtitles&&lock?.bars.y>0&&!lock.protect;
    const processing=detectBars||checkText||verifyLock||s.glow||s.mode==='elastic'||s.smooth;
    if(processing&&performance.now()-lastSample>450){sample(detectBars,checkText,verifyLock);lastSample=performance.now();}
    const protectedBar=s.subtitles&&lock?.protect;
    const crop=protectedBar?{...bars,bottom:0}:bars;
    const rect=framing(v,r.width,r.height,s,detect&&(!blocked||lock)?crop:{x:0,y:0});
    lastRect=rect;
    const currentLock=cropLocks.get(v);
    v.setAttribute('data-wideframe-crop-state',s.mode==='auto'?
      (currentLock?(currentLock.bars.y?'locked':'full'):'scanning'):'manual');
    const pct=(a,b)=>Math.max(0,100*a/b)+'%';
    const inset=[pct(rect.y,v.videoHeight),pct(v.videoWidth-rect.w-rect.x,v.videoWidth),pct(v.videoHeight-rect.h-rect.y,v.videoHeight),pct(rect.x,v.videoWidth)];
    styled('object-view-box','inset('+inset.join(' ')+')');
    styled('object-fit',['stretch','elastic'].includes(s.mode)?'fill':'contain');
    styled('object-position','center');const grade=filter();styled('filter',grade);
    styled('box-shadow',s.glow?'0 0 '+(12+s.glow*.8)+'px '+s.glow*.18+'px rgba('+tint+','+s.glow/100+')':'none');
    const wantsSurface=s.mode==='elastic'||s.smooth;
    const canDraw=!blocked&&!v.mediaKeys&&v.requestVideoFrameCallback;
    if(wantsSurface&&canDraw){
      if(!surface){surface=new FrameSurface(v);surface.rect=rect;surface.s=s;surface.start();}
      const canvas=surface.canvas;
      if(document.fullscreenElement===v&&!canvas.matches(':popover-open')){
        canvas.popover='manual';canvas.style.inset='auto';
        canvas.showPopover();
        if(switcher?.matches(':popover-open')){switcher.hidePopover();switcher.showPopover();}
      }else if(document.fullscreenElement!==v&&canvas.matches(':popover-open')){
        canvas.hidePopover();canvas.removeAttribute('popover');
      }
      surface.rect=rect;surface.s=s;surface.canvas.style.filter=grade;
      surface.canvas.style.zIndex=getComputedStyle(v).zIndex;
      // Keep built-in controls accessible while the pointer is over a native player.
      surface.canvas.style.clipPath=v.controls&&v.matches(':hover')?'inset(0 0 48px 0)':'none';
    }else if(surface){surface.stop();surface=null;}
    if(detect && previousRect && (beforeBars.x!==bars.x || beforeBars.y!==bars.y || (checkText&&protectedBar))){
      const from=transition?.video===v?transition.current():liveShape(v,previousRect,s,!!surface);
      transition?.stop();
      beginMotion(v,from,liveShape(v,rect,s,!!surface),!blocked&&!v.mediaKeys);
    }
    status=s.mode==='elastic'&&!canDraw?'Elastic unavailable · using uniform stretch':blocked?'Frame access restricted · manual framing available':wantsSurface&&!canDraw?'Native fullscreen · basic framing active':s.mode==='auto'?(bars.x||bars.y?'Crop locked for this video':'Full picture'):'Framing active';
    if(protectedBar)status='Locked · lower subtitle area preserved';
    else if(s.mode==='auto'&&!blocked&&!cropLocks.has(v))status='Scanning for black bars';
    if(surface)status+=' · '+surface.canvas.width+' × '+surface.canvas.height;
    if(framingPanel){
      const note=framingPanel.querySelector('small');
      const text=s.mode==='elastic'&&!canDraw?'Uniform stretch active. This player limits elastic rendering.':'';
      if(note.textContent!==text)note.textContent=text;
    }
  }
  let switcher=null,menu=null,hideTimer,framingPanel=null;
  let menuEvents, heldSlider=null, fineTune=false;
  function syncMenu(){
    if(!menu)return;
    if(!s.enabled)framingPanel.querySelector('small').textContent='';
    const active=s.enabled?s.mode:'original';
    menu.value=Array.from(menu.options).some(option=>option.value===active)?active:'';
    for(const button of framingPanel.querySelectorAll('button[data-mode]')){
      button.setAttribute('aria-pressed',String(button.dataset.mode===active));
    }
    menu.querySelector('[value=adjust]').hidden=!['auto','elastic'].includes(active);
    const showGeometry=s.enabled&&(fineTune||!['auto','elastic'].includes(active));
    for(const input of framingPanel.querySelectorAll('input')){
      const key=input.name;
      input.value=s[key];
      input.parentElement.querySelector('output').value=input.value+'%';
      input.parentElement.hidden=key==='elastic'?active!=='elastic':!showGeometry;
    }
    const ratio=framingPanel.querySelector('.adjustments select');
    ratio.value=s.ratio;
    ratio.parentElement.hidden=menu.value!=='ratio';
    framingPanel.querySelector('.adjustments').hidden=!(showGeometry||active==='elastic');
  }
  function reveal(){
    if(!switcher)return;
    switcher.style.opacity='1';switcher.style.pointerEvents='auto';
    clearTimeout(hideTimer);
    hideTimer=setTimeout(()=>{
      if(!switcher||heldSlider!==null)return;
      if(CSS.supports('selector(select:open)')&&framingPanel.querySelector('select:open')){
        reveal();return;
      }
      // A completed click can leave a button focused for the rest of playback.
      // Release that focus directly; clicking the underlying video would pause it.
      if(isX)framingPanel.ownerDocument.activeElement?.blur();
      switcher.shadowRoot.activeElement?.blur();
      switcher.style.opacity='0';switcher.style.pointerEvents='none';
    },2500);
  }
  function saveFraming(changes){
    write({...s,...changes}).catch(()=>{status='Could not save site settings';});
  }
  function fullscreenControls(){
    const fs=viewerRoot();
    if(fs===viewer && (!fs || (switcher?.isConnected && switcher.matches(':popover-open'))))return;
    if(isX && viewer!==fs && v)clear();
    viewer=fs;
    menuEvents?.abort();heldSlider=null;fineTune=false;
    clearTimeout(hideTimer);switcher?.remove();switcher=null;menu=null;framingPanel=null;
    if(!fs)return;
    switcher=document.createElement('div');
    switcher.setAttribute('popover','manual');
    switcher.style.cssText='position:fixed!important;inset:16px 16px auto auto!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;z-index:2147483647;color-scheme:dark';
    const shell=switcher.attachShadow({mode:'open'});
    const mount=fs.matches('video')?(fs.closest('dialog,[role="dialog"]')||document.body):fs;
    mount.append(switcher);
    let ui=shell, frame=null;
    if(isX){
      // A shadow root still propagates composed input events to X's capture
      // handlers. The controls need their own event document on this site.
      frame=document.createElement('iframe');
      frame.title='Wideframe controls';
      frame.setAttribute('data-wideframe-controls','');
      frame.style.cssText='display:block;border:0;width:214px;height:190px;pointer-events:inherit;background:transparent;color-scheme:normal;';
      shell.append(frame);
      ui=frame.contentDocument.body;
      ui.style.cssText='margin:0;background:transparent;color-scheme:dark;';
      frame.contentDocument.documentElement.style.cssText='background:transparent;overflow:hidden;';
    }
    const style=document.createElement('style');
    style.textContent=`
      :host{color-scheme:dark} section{width:214px;max-height:85vh;overflow:auto;box-sizing:border-box;padding:8px;border:1px solid #535457;border-radius:9px;background:#202124f5;color:#f1f1f2;font:13px system-ui}
      header{font-weight:650;margin:2px 2px 8px}header span{font-size:11px;color:#b1b2b5} .modes{display:grid;gap:4px;margin-bottom:6px}button{font:600 13px system-ui;text-align:left;border:1px solid #4c4d50;background:#323336;color:#f6f6f7;border-radius:5px;padding:6px 8px;cursor:pointer}button[aria-pressed=true]{background:#c8c9cb;color:#171819}button:hover{border-color:#c8c9cb}
      .adjustments{margin-top:8px;border-top:1px solid #4b4c4f}button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #c8c9cb;outline-offset:1px}
      select{font:600 13px system-ui;color:inherit;background:#343538;padding:6px;border:1px solid #5d5e62;border-radius:5px;width:100%;cursor:pointer}
      label{display:block;margin:9px 3px 3px}output{float:right;color:#e1e2e4}input{width:100%;margin:5px 0;accent-color:#c7c8ca}small{display:block;margin:7px 2px 0;color:#f3d698}small:empty,[hidden]{display:none}
    `;
    ui.append(style);
    framingPanel=document.createElement('section');ui.append(framingPanel);
    menu=document.createElement('select');
    menu.setAttribute('aria-label','Wideframe framing');
    for(const [value,label] of [['','Other framing options…'],['fill','Zoom to fill'],['custom','Custom framing'],['stretch','Uniform stretch'],['fit','Fit entire picture'],['ratio','Crop to aspect ratio'],['adjust','Adjust zoom and pan…']]){
      menu.add(new Option(label,value));
    }
    menu.options[0].disabled=true;
    const title=document.createElement('header');
    title.textContent='Wideframe ';
    const version=document.createElement('span');version.textContent=chrome.runtime.getManifest().version;
    title.append(version);framingPanel.append(title);
    const quick=document.createElement('div');quick.className='modes';
    for(const [value,label] of [['original','Original'],['auto','Remove black bars only'],['elastic','Elastic stretch']]){
      const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.mode=value;
      if(value==='auto'){
        button.title='Double-click to scan this video again';
        button.ondblclick=rescan;
      }
      button.onclick=()=>selectMode(value);quick.append(button);
    }
    const details=document.createElement('div');details.className='adjustments';
    framingPanel.append(quick,menu,details);
    const ratioLabel=document.createElement('label');ratioLabel.textContent='Aspect ratio';
    const ratio=document.createElement('select');ratio.setAttribute('aria-label','Aspect ratio');
    for(const [n,name] of [[1.333333,'4:3'],[1.6,'16:10'],[1.777778,'16:9'],[1.85,'1.85:1'],[2.333333,'21:9'],[2.39,'Cinema 2.39:1'],[3.555556,'32:9']])ratio.add(new Option(name,n));
    ratioLabel.append(ratio);details.append(ratioLabel);
    ratio.onchange=()=>saveFraming({ratio:Number(ratio.value)});
    for(const [key,title,min,max] of [['zoom','Zoom',100,300],['x','Horizontal pan',-100,100],['y','Vertical pan',-100,100],['elastic','Elastic strength',0,100]]){
      const label=document.createElement('label');label.textContent=title;
      const input=document.createElement('input'),out=document.createElement('output');
      input.type='range';input.name=key;input.setAttribute('aria-label',title);input.min=min;input.max=max;
      label.append(out,input);details.append(label);
      input.oninput=()=>{
        s={...s,[key]:Number(input.value)};
        out.value=input.value+'%';update();
      };
      input.onchange=()=>saveFraming({[key]:Number(input.value)});
    }
    const note=document.createElement('small');note.setAttribute('role','status');framingPanel.append(note);
    menu.onchange=()=>{
      if(menu.value==='adjust'){fineTune=true;syncMenu();framingPanel.querySelector('input[name=zoom]').focus();}
      else selectMode(menu.value);
    };
    function selectMode(value){
      fineTune=false;
      const next=value==='original'?{enabled:false}:{enabled:true,mode:value};
      if(['fill','auto','fit'].includes(value))Object.assign(next,{zoom:100,x:0,y:0});
      saveFraming(next);
    };
    menuEvents=new AbortController();
    const capture={capture:true,signal:menuEvents.signal};
    framingPanel.addEventListener('pointerdown',event=>{
      if(event.target.matches('input[type=range]'))heldSlider=event.pointerId;
      reveal();
    });
    const release=event=>{
      if(event.pointerId===heldSlider){heldSlider=null;reveal();}
    };
    document.addEventListener('pointerup',release,capture);
    document.addEventListener('pointercancel',release,capture);
    window.addEventListener('blur',()=>{heldSlider=null;reveal();},{signal:menuEvents.signal});
    for(const event of ['click','input','change'])framingPanel.addEventListener(event,reveal);
    for(const event of ['click','pointerdown','pointerup'])framingPanel.addEventListener(event,e=>e.stopPropagation());
    framingPanel.addEventListener('keydown',e=>{reveal();if(e.key!=='Escape')e.stopPropagation();});
    framingPanel.addEventListener('focusin',reveal);
    if(frame){
      const controls=frame.contentDocument;
      controls.addEventListener('pointermove',reveal,capture);
      controls.addEventListener('pointerup',release,capture);
      controls.addEventListener('pointercancel',release,capture);
      const sizePanel=()=>{
        framingPanel.style.maxHeight=Math.round(innerHeight*.85)+'px';
        frame.style.height=Math.ceil(framingPanel.getBoundingClientRect().height)+'px';
      };
      const observer=new ResizeObserver(sizePanel);
      observer.observe(framingPanel);
      menuEvents.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
      window.addEventListener('resize',sizePanel,{signal:menuEvents.signal});
      switcher.showPopover();syncMenu();sizePanel();
    }else{
      switcher.showPopover();syncMenu();
    }
    reveal();
    document.addEventListener('pointermove',reveal,capture);
  }
  function apply(next,knownBars){
    clear();if(knownBars)bars=knownBars;s={...defaults,...next};status=s.enabled?'Looking for video':'Original picture';syncMenu();update(true);refreshOriginalLayout();
  }
  const ready=chrome.storage.sync.get([site,'transitionSpeed']).then(data=>{speed=data.transitionSpeed||'smooth';if(!dirty)apply(data[site]||{});});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='sync')return;
    if(changes.transitionSpeed)speed=changes.transitionSpeed.newValue||'smooth';
    if(!changes[site])return;
    const next={...defaults,...changes[site].newValue};
    if(compareSettings){compareSettings=next;return;}
    if(Object.keys(defaults).some(k=>s[k]!==next[k]))show(next);
  });
  function show(next){
    const changing=s.enabled!==next.enabled || s.mode!==next.mode;
    const target=choose()?.video;
    const canAnimate=changing && durations[speed]>0 && target?.readyState>=2 && target.videoWidth>0;
    let from;
    if(canAnimate){
      from=(transition?.video===target?transition.current():null) || liveShape(target,target===v?lastRect:null,s,target===v && !!surface);
    }
    transition?.stop();transition=null;
    const oldBars=v===target&&source===target?.currentSrc?bars:null;
    const previouslyBlocked=target===v && blocked;
    apply(next,oldBars);
    if(canAnimate){
      const to=liveShape(target,s.enabled?lastRect:null,s,!!surface);
      beginMotion(target,from,to,!target.mediaKeys&&!previouslyBlocked&&!blocked);
    }
  }
  function beginMotion(target,from,to,readable){
    const motion=morphFraming(target,from,to,surface,switcher,readable,durations[speed]);
    transition=motion;
    motion?.finished.then(()=>{if(transition===motion)transition=null;});
  }
  async function write(next){
    dirty=true;compareSettings=null;
    show(next);
    await chrome.storage.sync.set({[site]:s});
  }
  globalThis.wideframeInfo=()=>{
    const hit=choose();return hit?{score:hit.score,site:location.hostname||'Local file',settings:compareSettings||s,status}:null;
  };
  chrome.runtime.onMessage.addListener((msg,_,reply)=>{
    if(msg.wideframe==='rescan'){rescan();reply({ok:true});return;}
    if(msg.wideframe==='save'){ready.then(()=>write(msg.settings)).then(()=>reply({ok:true}),e=>reply({error:e.message}));return true;}
    if(msg.wideframe==='status'){reply(globalThis.wideframeInfo());}
  });
  function endCompare(){
    if(!compareSettings)return;
    const saved=compareSettings;compareSettings=null;show(saved);
  }
  document.addEventListener('keydown',e=>{
    if(e.code!=='Backquote'||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(e.composedPath().some(el=>el?.matches?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')))return;
    if(!compareSettings&&(!s.enabled||!choose()))return;
    e.preventDefault();e.stopPropagation();
    if(e.repeat||compareSettings)return;
    compareSettings={...s};show({...s,enabled:false});
  },true);
  document.addEventListener('keyup',e=>{if(e.code==='Backquote'&&compareSettings){e.preventDefault();e.stopPropagation();endCompare();}},true);
  window.addEventListener('blur',endCompare);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)endCompare();});
  document.addEventListener('keydown',e=>{
    if(e.altKey&&e.shiftKey&&e.code==='KeyZ'&&!e.repeat&&!e.target?.closest?.('input,textarea,[contenteditable=true]')&&choose()){
      e.preventDefault();write({...s,enabled:!s.enabled}).catch(()=>{status='Could not save site settings';});
    }
  },true);
  let viewerCheck=0;
  setInterval(()=>{
    if(document.hidden)return;
    if(document.fullscreenElement || viewer || (isX && performance.now()-viewerCheck>=450)){
      viewerCheck=performance.now();fullscreenControls();
    }
    update();
  },300);
  document.addEventListener('fullscreenchange',()=>{
    transition?.stop();transition=null;
    fullscreenControls();update(true);refreshOriginalLayout();
    if(document.fullscreenElement && switcher){
      if(!isX && switcher.matches(':popover-open')){
        switcher.hidePopover();switcher.showPopover();
      }
      reveal();
    }
  });
})();
