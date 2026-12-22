const defaults = { enabled:false, quality:'auto', subtitles:false, mode:'auto', ratio:2.39, elastic:100, zoom:100, x:0, y:0, brightness:100, contrast:100, vibrance:0, sharp:0, highlights:0, glow:0, smooth:false };
const presets = {
  Cinema:{mode:'auto',contrast:105,vibrance:12,highlights:12,glow:24},
  Sport:{mode:'fill',sharp:20,vibrance:18,smooth:true},
  Animation:{mode:'auto',vibrance:20,sharp:10,glow:20},
  Natural:{mode:'fit'}
};
