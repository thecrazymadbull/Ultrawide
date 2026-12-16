// Keep the old framing on screen briefly while the new mode starts rendering.
function animateFraming(video, rendered, previousRect) {
  if (!video || video.readyState < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const bounds = video.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const timing = {duration: 320, easing: 'cubic-bezier(.22,.68,.24,1)'};
  const snapshot = document.createElement('canvas');
  const ratio = Math.min(1, 1280 / bounds.width, 720 / bounds.height);
  snapshot.width = Math.max(1, Math.round(bounds.width * ratio));
  snapshot.height = Math.max(1, Math.round(bounds.height * ratio));
  const ctx = snapshot.getContext('2d');
  try {
    if (video.mediaKeys || !ctx) throw new Error('Native transition');
    const w = snapshot.width, h = snapshot.height;
    ctx.fillStyle = 'black'; ctx.fillRect(0, 0, w, h);
    if (rendered && !rendered.hidden && rendered.width > 0) {
      ctx.drawImage(rendered, 0, 0, w, h);
    } else {
      const rect = previousRect || {x:0, y:0, w:video.videoWidth, h:video.videoHeight};
      const fit = getComputedStyle(video).objectFit;
      const scale = fit === 'cover' ? Math.max(w/rect.w,h/rect.h) : Math.min(w/rect.w,h/rect.h);
      const dw = fit === 'fill' ? w : rect.w*scale;
      const dh = fit === 'fill' ? h : rect.h*scale;
      ctx.drawImage(video, rect.x, rect.y, rect.w, rect.h, (w-dw)/2, (h-dh)/2, dw, dh);
    }
    snapshot.setAttribute('aria-hidden','true');
    snapshot.style.cssText='position:fixed!important;inset:auto;pointer-events:none!important;border:none!important;padding:0!important;margin:0!important;background:black!important;';
    snapshot.style.width=bounds.width+'px'; snapshot.style.height=bounds.height+'px';
    snapshot.style.filter=getComputedStyle(rendered || video).filter;
    const anchor=rendered || video;
    anchor.after(snapshot);
    if(document.fullscreenElement===video){
      snapshot.popover='manual';snapshot.showPopover();
    }
    snapshot.style.left='0px';snapshot.style.top='0px';
    const origin=snapshot.getBoundingClientRect();
    snapshot.style.left=(bounds.left-origin.left)+'px';snapshot.style.top=(bounds.top-origin.top)+'px';
    snapshot.style.zIndex=getComputedStyle(anchor).zIndex;
    const animation=snapshot.animate([{opacity:1},{opacity:0}],timing);
    animation.finished.then(()=>snapshot.remove(),()=>snapshot.remove());
    return ()=>{animation.cancel();snapshot.remove();};
  } catch {
    snapshot.remove();
    const animation=video.animate([{opacity:.65},{opacity:1}],timing);
    return ()=>animation.cancel();
  }
}
