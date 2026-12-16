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
  for (const key of ['x','y','w','h','dw','dh','warp'])
    shape[key] = from[key] + (to[key]-from[key])*eased;
  return shape;
}

function liveShape(video, rect, state, elasticActive) {
  const bounds=video.getBoundingClientRect();
  rect ||= {x:0,y:0,w:video.videoWidth,h:video.videoHeight};
  return frameShape(rect,bounds.width,bounds.height,getComputedStyle(video).objectFit,
    elasticActive && state.mode==='elastic' ? state.elastic : 0);
}

function morphFraming(video, from, to, steadySurface, panel, readable) {
  if (!video || video.readyState<2 || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const duration=720, start=performance.now();
  const current=()=>mixShape(from,to,(performance.now()-start)/duration);
  // On restricted players, animate the native video to its new width and height.
  if (!readable || !video.requestVideoFrameCallback) {
    const animation=video.animate([
      {scale:from.dw/to.dw+' '+from.dh/to.dh},
      {scale:'1 1'}
    ],{duration,easing:'cubic-bezier(.42,0,.58,1)'});
    return {current, stop:()=>animation.cancel(), finished:animation.finished.catch(()=>{})};
  }
  const layer=new FrameSurface(video);
  layer.s={smooth:false};
  layer.rect=to;
  layer.shapeAt=current;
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
  if(video.controls && video.matches(':hover'))canvas.style.clipPath='inset(0 0 48px 0)';
  let resolve, stopped=false;
  const finished=new Promise(done=>{resolve=done;});
  const timer=setTimeout(stop,duration+20);
  function stop(){
    if(stopped)return;
    stopped=true;clearTimeout(timer);layer.stop();resolve();
  }
  return {current,stop,finished};
}
