// Trim only paired, nearly symmetric bands around a sufficiently bright picture.
function measureBars(p,w,h) {
  function bright(x,y) {
    const i=4*(y*w+x);
    return Math.max(p[i],p[i+1],p[i+2])>28;
  }
  function depth(vertical,reverse) {
    const main=vertical?h:w, cross=vertical?w:h;
    for(let a=0;a<main*.35;a++){
      let lit=0,count=0;
      for(let b=Math.floor(cross*.12);b<cross*.88;b+=2){
        const t=reverse?main-1-a:a;
        lit+=vertical?bright(b,t):bright(t,b);count++;
      }
      if(lit/count>.10)return a;
    }
    return 0;
  }
  let lit=0;
  for(let y=h>>2;y<h*.75;y+=2)for(let x=w>>2;x<w*.75;x+=2)lit+=bright(x,y);
  if(lit<w*h*.005)return null;
  function pair(vertical){
    const a=depth(vertical,false), b=depth(vertical,true), size=vertical?h:w;
    return Math.abs(a-b)<=size*.045 && Math.min(a,b)>=2?Math.min(a,b)/size:0;
  }
  return {x:pair(false),y:pair(true)};
}
// Compute the visible source rectangle in intrinsic video pixels.
function framing(v,w,h,s,bars) {
  const vw=v.videoWidth,vh=v.videoHeight;
  let cw=vw*(1-2*bars.x),ch=vh*(1-2*bars.y);
  const baseW=cw,baseH=ch;
  if(['fill','ratio'].includes(s.mode)){
    const r=s.mode==='ratio'?s.ratio:w/h;
    cw=Math.min(cw,ch*r);ch=Math.min(ch,cw/r);
  }
  cw/=s.zoom/100;ch/=s.zoom/100;
  return {x:vw*bars.x+(baseW-cw)*(s.x+100)/200,y:vh*bars.y+(baseH-ch)*(s.y+100)/200,w:cw,h:ch};
}
class FrameSurface {
  constructor(v) {
    this.v=v;this.canvas=document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden','true');
    this.ctx=this.canvas.getContext('2d');
    this.frames=[document.createElement('canvas'),document.createElement('canvas')];
    this.last=0;this.period=42;this.count=0;
  }
  start(){
    this.v.after(this.canvas);
    this.canvas.style.cssText='position:fixed!important;pointer-events:none!important;margin:0!important;padding:0!important;border:none!important;';
    const capture=(now,meta)=>{
      this.cb=this.v.requestVideoFrameCallback(capture);
      const f=this.frames[this.count%2],v=this.v;
      const scale=Math.min(1,1920/v.videoWidth,1080/v.videoHeight);
      const w=Math.round(v.videoWidth*scale),h=Math.round(v.videoHeight*scale);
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
      const w=Math.max(1,Math.min(1920,Math.round(r.width))),h=Math.max(1,Math.round(w*r.height/Math.max(1,r.width)));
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
        const curve=u=>{const a=2*u-1;return (1+central*a+(1-central)*a*a*a)/2;};
        for(let i=0;i<64;i++){
          const left=Math.round(dw*curve(i/64)),right=Math.round(dw*curve((i+1)/64));
          if(right>left)ctx.drawImage(f,x+sw*i/64,y,sw/64,sh,dx+left,dy,right-left,dh);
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
