// Estimate local optical flow on a 3x3 neighborhood. Clamp uncertain vectors and
// crossfade across scene cuts. Only upload textures when a new video frame arrives.
class MotionMixer {
  constructor(){
    this.canvas=document.createElement('canvas');
    const gl=this.gl=this.canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,preserveDrawingBuffer:false});
    if(!gl)throw Error('WebGL unavailable');
    const build=(type,source)=>{
      const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));return shader;
    };
    const vert=build(gl.VERTEX_SHADER,'attribute vec2 p; varying vec2 uv; void main(){uv=vec2(p.x,-p.y)*0.5+0.5;gl_Position=vec4(p,0.,1.);}');
    const frag=build(gl.FRAGMENT_SHADER,`
precision highp float;
uniform sampler2D older,newer;
uniform vec2 stepUV;
uniform float phase;
varying vec2 uv;
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
float prev(vec2 p){return lum(texture2D(older,p).rgb);}
void main(){
  vec3 a=texture2D(older,uv).rgb,b=texture2D(newer,uv).rgb;
  float xx=.001,xy=0.,yy=.001,xt=0.,yt=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 q=uv+vec2(float(i),float(j))*stepUV;
    float gx=.5*(prev(q+vec2(stepUV.x,0.))-prev(q-vec2(stepUV.x,0.)));
    float gy=.5*(prev(q+vec2(0.,stepUV.y))-prev(q-vec2(0.,stepUV.y)));
    float dt=lum(texture2D(newer,q).rgb)-prev(q);
    xx+=gx*gx;xy+=gx*gy;yy+=gy*gy;xt+=gx*dt;yt+=gy*dt;
  }
  vec2 flow=clamp(vec2(xy*yt-yy*xt,xy*xt-xx*yt)/max(.000001,xx*yy-xy*xy),vec2(-3.),vec2(3.))*stepUV;
  vec3 p=texture2D(older,uv-flow*phase).rgb;
  vec3 n=texture2D(newer,uv+flow*(1.-phase)).rgb;
  float trust=1.-smoothstep(.10,.36,abs(lum(p)-lum(n)));
  gl_FragColor=vec4(mix(mix(a,b,phase),mix(p,n,phase),trust),1.);
}`);
    const program=gl.createProgram();gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const pos=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
    this.phase=gl.getUniformLocation(program,'phase');this.stepUV=gl.getUniformLocation(program,'stepUV');
    this.textures=['older','newer'].map((name,i)=>{
      const texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texture);
      for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
      for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
      gl.uniform1i(gl.getUniformLocation(program,name),i);return texture;
    });
  }
  mix(old,next,t,count){
    const gl=this.gl,c=this.canvas;
    if(gl.isContextLost())throw Error('Context lost');
    if(c.width!==next.width||c.height!==next.height){c.width=next.width;c.height=next.height;gl.viewport(0,0,c.width,c.height);}
    if(this.index!==count){
      [old,next].forEach((frame,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,this.textures[i]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame);});
      this.index=count;
    }
    gl.uniform2f(this.stepUV,3/c.width,3/c.height);gl.uniform1f(this.phase,t);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    return c;
  }
  stop(){this.gl.getExtension('WEBGL_lose_context')?.loseContext();}
}
