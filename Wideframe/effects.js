// Crop only uniform near-black edge rows with a clear, wide picture boundary.
// Dark scenery and sparse highlights are picture content, not encoded bars.
function measureBars(p,w,h) {
  const peak=(x,y)=>{const i=4*(y*w+x);return Math.max(p[i],p[i+1],p[i+2]);};
  function depth(reverse){
    let rows=0;
    for(let a=0;a<Math.floor(h*.22);a++){
      const y=reverse?h-1-a:a;
      const values=[];
      for(let x=1;x<w-1;x++)values.push(peak(x,y));
      values.sort((a,b)=>a-b);
      const low=values[Math.floor(values.length*.05)],high=values[Math.floor(values.length*.95)];
      // Permit small compression noise in black bars, but preserve any genuine
      // bright highlight and any textured/gradient dark picture row.
      if(high>16 || high-low>6 || values[values.length-1]>28)break;
      rows++;
    }
    return rows>=2 && rows<Math.floor(h*.22)?rows:0;
  }
  const top=depth(false),bottom=depth(true);
  if(top<2 || bottom<2 || Math.abs(top-bottom)>1)return {x:0,y:0};
  // Dark films need not be bright immediately below their letterbox border.
  // Instead require distributed picture detail inside the candidate rectangle.
  let occupied=0;
  for(let column=0;column<8;column++){
    let lit=0,total=0;
    const left=Math.floor(w*(.1+column*.1)),right=Math.floor(w*(.2+column*.1));
    for(let y=top;y<h-bottom;y++)for(let x=left;x<right;x++){
      total++;if(peak(x,y)>32)lit++;
    }
    if(total && lit/total>.03)occupied++;
  }
  if(occupied<5)return null; // Reject centered logo-only frames.
  return {x:0,y:Math.max(0,Math.min(top,bottom)-1)/h};
}

// Positive picture detail in a previously removed area can release a bad lock.
// Darkness can never increase a locked crop.
function pictureInCrop(data,w,h,bar){
  const rows=Math.max(0,Math.floor(bar*h)-1);
  let lit=0,total=0;
  for(let y=0;y<rows;y++)for(let x=1;x<w-1;x++){
    for(const row of [y,h-1-y]){
      const i=(row*w+x)*4;total++;
      if(Math.max(data[i],data[i+1],data[i+2])>40)lit++;
    }
  }
  return total>0 && lit/total>.025;
}

// Compute the visible source rectangle in intrinsic video pixels.
function framing(v,w,h,s,bars) {
  const vw=v.videoWidth,vh=v.videoHeight;
  // Remove bars only preserves the complete source width and never inherits
  // zoom or pan from another mode. Dark side scenery is not a crop target.
  if(s.mode==='auto')return {
    x:0,y:vh*bars.y,w:vw,h:vh*(1-bars.y-(bars.bottom??bars.y))
  };
  let cw=vw*(1-2*bars.x),ch=vh*(1-bars.y-(bars.bottom??bars.y));
  const baseW=cw,baseH=ch;
  if(['fill','ratio'].includes(s.mode)){
    const r=s.mode==='ratio'?s.ratio:w/h;
    cw=Math.min(cw,ch*r);ch=Math.min(ch,cw/r);
  }
  cw/=s.zoom/100;ch/=s.zoom/100;
  return {x:vw*bars.x+(baseW-cw)*(s.x+100)/200,y:vh*bars.y+(baseH-ch)*(s.y+100)/200,w:cw,h:ch};
}
// Render at the display's pixel density, within the selected canvas budget.
function renderSize(width,height,limit){
  const scale=Math.min(1,limit/Math.max(width,height),limit*9/16/Math.min(width,height));
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))];
}

class RenderBudget {
  constructor(){
    this.level=2;
    this.good=0;
    this.limit=3840;
  }
  sample(video,now,mode){
    if(mode!=='auto'){
      this.limit=mode==='eco'?1920:3840;
      return;
    }
    if(video.paused || video.seeking || document.hidden){
      this.baseline=null;
      return;
    }
    const q=video.getVideoPlaybackQuality();
    if(!this.baseline){this.baseline=q;this.start=now;return;}
    if(now-this.start<3000)return;
    const total=q.totalVideoFrames-this.baseline.totalVideoFrames;
    const lost=q.droppedVideoFrames-this.baseline.droppedVideoFrames;
    this.baseline=q;this.start=now;
    if(total<24)return;
    if(lost/total>.04){
      this.level=Math.max(0,this.level-1);
      this.good=0;
    }else{
      this.good=lost/total<.01?this.good+1:0;
      if(this.good>=5){this.level=Math.min(2,this.level+1);this.good=0;}
    }
    this.limit=[1920,2560,3840][this.level];
  }
}

// At full strength the central third stays proportional. The outer segments
// ease into the stretch with a continuous slope at both boundaries.
function elasticPoint(u,central){
  const a=2*u-1;
  const edge=Math.max(0,(Math.abs(a)-1/3)*1.5);
  return (1+central*a+(1-central)*Math.sign(a)*edge*edge)/2;
}

// Look for several narrow high-contrast strokes in the lower encoded bar.
function subtitleInBar(data,w,h,bar){
  let rows=0;
  for(let y=Math.ceil((1-bar)*h)+1;y<h;y++){
    let bright=0,strokes=0,previous=false;
    for(let x=Math.floor(.12*w);x<.88*w;x++){
      const offset=(y*w+x)*4;
      const lit=data[offset]+data[offset+1]+data[offset+2]>310;
      if(lit&&!previous)strokes++;
      if(lit)bright++;
      previous=lit;
    }
    if(strokes>=4 && bright<w*.5 && ++rows>=2)return true;
  }
  return false;
}

class FrameSurface {
  constructor(v) {
    this.v=v;this.canvas=document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden','true');
    this.ctx=this.canvas.getContext('2d');
    this.frames=[document.createElement('canvas'),document.createElement('canvas')];
    this.budget=new RenderBudget();
    this.last=0;this.period=42;this.count=0;
  }
  start(){
    this.v.after(this.canvas);
    this.canvas.style.cssText='position:fixed!important;pointer-events:none!important;margin:0!important;padding:0!important;border:none!important;';
    const capture=(now,meta)=>{
      this.cb=this.v.requestVideoFrameCallback(capture);
      const f=this.frames[this.count%2],v=this.v;
      this.budget.sample(v,now,this.s.quality||'auto');
      const [w,h]=renderSize(v.videoWidth,v.videoHeight,this.budget.limit);
      if(!w||!h)return;
      if(f.width!==w||f.height!==h){f.width=w;f.height=h;}
      f.getContext('2d').drawImage(v,0,0,w,h);
      this.count++;
      if(this.last)this.period=Math.max(8,Math.min(120,now-this.last));
      this.last=now;
    };
    if(this.v.readyState>=2)capture(performance.now(),null);
    else this.cb=this.v.requestVideoFrameCallback(capture);
    const draw=(now)=>{
      this.raf=requestAnimationFrame(draw);
      if(!this.rect||!this.count)return;
      const v=this.v,r=this.displayBounds||v.getBoundingClientRect(),c=this.canvas,ctx=this.ctx;
      // Fixed coordinates are relative to the nearest transformed containing block.
      c.style.left='0px';c.style.top='0px';
      const origin=c.getBoundingClientRect();
      c.style.left=(r.left-origin.left)+'px';c.style.top=(r.top-origin.top)+'px';
      c.style.width=r.width+'px';c.style.height=r.height+'px';
      const [w,h]=renderSize(r.width*devicePixelRatio,r.height*devicePixelRatio,this.budget.limit);
      if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
      const newest=this.frames[(this.count-1)%2],old=this.frames[this.count%2];
      const t=this.s.smooth&&!v.paused&&this.count>1?Math.min(1,Math.max(0,(now-this.last)/this.period)):1;
      ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
      const stretch=['elastic','stretch'].includes(this.s.mode);
      const shape=this.shapeAt ? this.shapeAt(now) : frameShape(this.rect,w,h,stretch?'fill':'contain',this.s.mode==='elastic'?this.s.elastic:0);
      const box=shape,dw=shape.dw*w,dh=shape.dh*h;
      const render=(f)=>{
        const x=box.x*f.width/v.videoWidth,y=box.y*f.height/v.videoHeight,sw=box.w*f.width/v.videoWidth,sh=box.h*f.height/v.videoHeight;
        const dx=(w-dw)/2+(shape.offsetX||0)*w,dy=(h-dh)/2+(shape.offsetY||0)*h;
        if(shape.warp<0.000001){ctx.drawImage(f,x,y,sw,sh,dx,dy,dw,dh);return;}
        const central=1-shape.warp/shape.dw;
        const curve=u=>elasticPoint(u,central);
        const strips=Math.max(64,Math.ceil(dw/16));
        for(let i=0;i<strips;i++){
          const left=Math.round(dw*curve(i/strips)),right=Math.round(dw*curve((i+1)/strips));
          if(right>left)ctx.drawImage(f,x+sw*i/strips,y,sw/strips,sh,dx+left,dy,right-left,dh);
        }
      };
      if(t<1&&!this.fallback){
        try{
          this.mixer??=new MotionMixer();
          render(this.mixer.mix(old,newest,t,this.count));return;
        }catch{this.fallback=true;this.mixer?.stop();this.mixer=null;}
      }
      if(t<1)render(old);
      ctx.globalAlpha=t;render(newest);ctx.globalAlpha=1;
    };
    draw(performance.now());
  }
  stop(){this.mixer?.stop();cancelAnimationFrame(this.raf);this.v.cancelVideoFrameCallback(this.cb);this.canvas.remove();}
}
