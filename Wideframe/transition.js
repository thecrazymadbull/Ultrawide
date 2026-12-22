// Width and warp are expressed as fractions of the player. Interpolating both
// keeps the image center fixed while the outer edges travel into the bars.
function frameShape(rect, width, height, fit, elastic = 0) {
  const scale = fit === 'cover' ? Math.max(width/rect.w,height/rect.h) : Math.min(width/rect.w,height/rect.h);
  const dw = fit === 'fill' ? 1 : rect.w*scale/width;
  const dh = fit === 'fill' ? 1 : rect.h*scale/height;
  const warp = elastic/100 * Math.max(0, dw - dh*(height/width)*(rect.w/rect.h));
  return {...rect, dw, dh, warp};
}

function mixShape(from, to, progress) {
  const t = Math.max(0,Math.min(1,progress));
  const eased = t*t*(3-2*t);
  const shape = {};
  for (const key of ['x','y','w','h','dw','dh','warp','cx','cy'])
    shape[key] = from[key] + (to[key]-from[key])*eased;
  return shape;
}

function liveShape(video, rect, state, elasticActive) {
  const bounds=video.getBoundingClientRect();
  rect ||= {x:0,y:0,w:video.videoWidth,h:video.videoHeight};
  const shape=frameShape(rect,bounds.width,bounds.height,getComputedStyle(video).objectFit,
    elasticActive && state.mode==='elastic' ? state.elastic : 0);
  return {...shape, dw:shape.dw*bounds.width, dh:shape.dh*bounds.height,
    warp:shape.warp*bounds.width, cx:bounds.left+bounds.width/2, cy:bounds.top+bounds.height/2,
    bounds};
}

// Capture both endpoints in viewport pixels. Players can resize or recenter the
// video element itself when the destination mode is applied.
function morphFraming(video, from, to, steadySurface, panel, readable, duration) {
  if(!duration || !video || video.readyState<2 || !from || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  if(!from.dw || !to.dw || !from.dh || !to.dh)return;
  const a=from.bounds,b=to.bounds;
  const left=Math.min(a.left,b.left),top=Math.min(a.top,b.top);
  const bounds={left,top,width:Math.max(a.left+a.width,b.left+b.width)-left,
    height:Math.max(a.top+a.height,b.top+b.height)-top};
  if(!readable || !video.requestVideoFrameCallback){
    const start=performance.now();
    const animation=video.animate([
      {translate:(from.cx-to.cx)+'px '+(from.cy-to.cy)+'px',scale:from.dw/to.dw+' '+from.dh/to.dh},
      {translate:'0px 0px',scale:'1 1'}
    ],{duration,easing:'cubic-bezier(.42,0,.58,1)'});
    return {video,current:()=>({...mixShape(from,to,(performance.now()-start)/duration),bounds}),
      stop:()=>animation.cancel(),finished:animation.finished.catch(()=>{})};
  }

  const layer=new FrameSurface(video);
  let start,last=from,resolve,stopped=false,finishFrame;
  const finished=new Promise(done=>{resolve=done;});
  layer.s={smooth:false,quality:steadySurface?.s.quality||'auto'};
  layer.rect=to;
  layer.displayBounds=bounds;
  layer.shapeAt=now=>{
    start??=now;
    const progress=(now-start)/duration;
    last=mixShape(from,to,progress);
    if(progress>=1 && !finishFrame)finishFrame=requestAnimationFrame(stop);
    return {...last,dw:last.dw/bounds.width,dh:last.dh/bounds.height,warp:last.warp/bounds.width,
      offsetX:(last.cx-left)/bounds.width-.5,offsetY:(last.cy-top)/bounds.height-.5};
  };
  layer.canvas.dataset.wideframeMorph='true';
  layer.start();
  if(steadySurface)steadySurface.canvas.after(layer.canvas);
  const canvas=layer.canvas;
  canvas.style.filter=getComputedStyle(steadySurface?.canvas || video).filter;
  canvas.style.zIndex=getComputedStyle(steadySurface?.canvas || video).zIndex;
  if(document.fullscreenElement===video){
    canvas.popover='manual';canvas.style.inset='auto';canvas.showPopover();
    if(panel?.matches(':popover-open')){panel.hidePopover();panel.showPopover();}
  }
  function stop(){
    if(stopped)return;
    stopped=true;cancelAnimationFrame(finishFrame);layer.stop();resolve();
  }
  return {video,current:()=>({...last,bounds}),stop,finished};
}
