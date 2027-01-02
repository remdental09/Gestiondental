// Geometry is fetched only by an open viewer. All graphics resources and
// input handlers belong to this instance, never to the clinical form.
const VS = `precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 albedo; // gamma rgb rough
attribute vec3 extras; // metal occlusion treatment
uniform mat3 U;
uniform vec2 sc;
uniform vec3 pivot;
uniform vec2 shift;
uniform float dist;
varying vec3 point, norm, viewpos;
varying vec4 rgbR;
varying vec3 MAF;
void main(){
 point=position*.0005;
 viewpos=U*(point-pivot);
 norm=U*normal;
 rgbR=albedo;MAF=extras;
 float w=1.-viewpos.z/dist;
 gl_Position=vec4(viewpos.xy*sc+shift*w,-viewpos.z*.023,w);
}
`;
const FS = `precision highp float;
varying vec3 point,norm,viewpos;
varying vec4 rgbR;
varying vec3 MAF;
uniform float dist;
uniform float mark;
uniform float alphaTooth;
uniform int mode;
uniform sampler2D noiseMap;
uniform mat3 U;
uniform float light;
float sat(float x){return clamp(x,0.,1.);}
vec3 rawnoise(vec3 x){
 vec3 cell=floor(x);
 vec3 f=fract(x);f=f*f*(3.0-2.0*f);
 vec2 a=vec2(37.,17.);
 vec2 st=cell.xy+f.xy+a*cell.z+0.5;
 vec3 c=texture2D(noiseMap,st/256.).rgb;
 vec3 d=texture2D(noiseMap,(st+a)/256.).rgb;
 return mix(c,d,f.z)-0.5;
}
float panel(vec3 r,vec3 l,vec3 up,vec2 size,float blur){
 vec3 m=normalize(cross(l,up));vec3 n=cross(m,l);
 float side=dot(r,l);
 vec2 p=abs(vec2(dot(m,r),dot(n,r)))/max(side,.001)-size;
 float d=length(max(p,0.))+min(max(p.x,p.y),0.);
 float fact=min(size.x,size.y)/(min(size.x,size.y)+blur*.83);
 return (1.-smoothstep(-blur,blur,d))*fact*fact*smoothstep(0.,.03,side);
}
void main(){
 float path=MAF.z;
 if(mode==1 && path<.46)discard;
 if(mode==2 && path>=.46)discard;
 vec3 X=point;
 vec3 V=normalize(vec3(0.,0.,dist)-viewpos);
 float neck=smoothstep(-.17,.63,X.z);
 float enamel=neck*(1.-path);
 vec3 n1=rawnoise(X*vec3(4.4,4.4,1.36));
 vec3 n2=rawnoise(X*16.7);
 vec3 n3=rawnoise(X*1.73);
 vec3 micro=n1*.048+n2*.048+n3*.015;
 vec3 raw=normalize(norm);
 vec3 N=normalize(raw+(U*micro)*(1.39-.78*enamel+path*.29));
 if(!gl_FrontFacing)N=-N;
 float NV=sat(dot(N,V));
 float edge=pow(1.-NV,3.5);
 float ao=MAF.g;
 float rough=clamp(rgbR.w+.021*n2.x+.024*n1.z,.10,.66);
 float steel=MAF.x;
 vec3 base=rgbR.xyz;
 base+=vec3(1.,.89,.72)*(.016*n1.x+.024*n2.z+.009*n3.y)*(.8+1.2*path+1.56*steel);
 base=pow(max(base,vec3(.001)),vec3(2.2));
 vec3 K=normalize(vec3(-.77,.87,.69)), F=normalize(vec3(1.2,.41,.36));
 vec3 back=normalize(vec3(.36,1.,-.85));
 vec3 side=normalize(vec3(-1.,-.1,-.76));
 vec3 bounce=normalize(vec3(.25,-1.,.54));
 // broad wrapped diffuse for mineral, tighter on rough enamel loss
 float lit=sat((dot(N,K)+.30)/1.30);
 float fill=sat((dot(N,F)+.21)/1.21);
 float under=sat((dot(N,bounce)+.28)/1.28);
 vec3 tone=vec3(.139,.139,.153)
   +vec3(1.,.924,.82)*lit*.93
   +vec3(.71,.839,1.)*.39*fill
   +vec3(1.,.738,.454)*.273*under
   +vec3(.76,.915,1.)*pow(sat(dot(N,back)),1.63)*1.31
   +vec3(.68,.819,1.)*pow(sat(dot(N,side)),1.62)*1.18;
 tone+=vec3(.077,.088,.104)*sat(dot(N,V))*enamel;
 tone+=vec3(.14,.073,.036)*pow(1.-NV,1.44)*(1.-steel);
 vec3 diffuse=base*tone*pow(ao,1.99);
 if(mode==3){
  diffuse+=base*.24;
  diffuse+=vec3(.104,.006,.004)*pow(1.-NV,1.6);
 }
 vec3 R=reflect(-V,N);
 float blur=rough*rough*2.16;
 vec3 UP=vec3(0.,1.,0.);
 vec3 spec=vec3(1.,.956,.899)*panel(R,K,vec3(-.31,1.,0.),vec2(.27,.36),blur)*4.1;
 spec+=vec3(.845,.928,1.)*panel(R,F,vec3(.32,1.,0.),vec2(.074,.415),blur)*8.15;
 spec+=vec3(1.,.97,.92)*panel(R,normalize(vec3(-.44,.19,1.)),vec3(-.18,1.,0.),vec2(.041,.244),blur)*11.65;
 spec+=vec3(1.,.97,.897)*panel(R,normalize(vec3(.11,.59,1.)),vec3(-.22,1.,0.),vec2(.164,.028),blur)*10.96;
 spec+=vec3(.84,.933,1.)*panel(R,back,vec3(0.,1.,.18),vec2(.421,.106),blur)*8.21;
 spec+=vec3(.81,.916,1.)*panel(R,side,UP,vec2(.112,.58),blur)*7.32;
 spec+=vec3(1.,.78,.46)*panel(R,bounce,UP,vec2(.32,.36),blur)*.71;
 spec+=vec3(.078,.099,.128)+.13*max(R.y,0.);
 spec+=vec3(.32,.35,.39)*sat(dot(R,K))*.8;
 spec*=ao*ao;
 float fres=pow(1.-NV,4.6);
 vec3 F0=mix(vec3(.055),base,steel);
 vec3 color=diffuse*(1.-.93*steel)+spec*(F0+(1.-F0)*fres)*(.89+.42*enamel);
 color+=vec3(.044,.061,.081)*edge*enamel;
 if(mode==1)color*=1.12;
 float outA=1.;
 if(mode==2){
  vec3 glass=mix(vec3(.24,.36,.44),base,.59)*(.65+.28*lit+.28*fill)+spec*.14+vec3(.34,.64,.93)*edge*.62;
  color=mix(glass,color,smoothstep(.47,1.,alphaTooth));
  outA=clamp(alphaTooth+edge*.64+.042*spec.g,0.,1.);
  if(!gl_FrontFacing)outA*=.29;
 }
 if(mode==3)color*=1.10;
 vec3 blue=vec3(.12,.685,.66)*(.44+.71*lit+.24*fill);
 color=mix(color,blue,mark*.71*smoothstep(.13,.79,path));
 color+=mark*.22*vec3(.3,1.,.92)*smoothstep(.1,.4,path)*(1.-smoothstep(.4,.84,path));
 // gentle shoulder with highlight retention
 color*=light*mix(.765,.96,steel);
 vec3 shoulder=max(color-.58,0.);
 color=min(color,vec3(.58))+.45*(1.-exp(-shoulder/.45));
 color=pow(max(color,vec3(.0)),vec3(1./2.2));
 gl_FragColor=vec4(color,outA);
}
`;

export function createMolarEngine(canvas, bytes, choice, onChange, onFailure, startView) {
// Rasterizador independiente para los equipos sin WebGL.
function softwareRenderer(){
 const layer=document.createElement('canvas'), ctx=layer.getContext('2d',{alpha:true});
 if(!ctx)throw Error('Canvas 2D');
 layer.className=canvas.className;layer.style.pointerEvents='none';layer.setAttribute('aria-hidden','true');
 canvas.before(layer);canvas.style.opacity='0';
 const cache=[];
 let target,depth,inDepth,intern;
 function data(id){
  if(cache[id])return cache[id];
  const b=bytes[id];
  const [n,nface]=new Uint32Array(b.buffer,0,2),pos=new Int16Array(b.buffer,8,n*8),normal=new Int8Array(b.buffer,8,16*n),rgb=new Uint8Array(b.buffer,8,16*n);
  let verts=new Float32Array(n*16);
  for(let i=0,j=0;i<n;i++,j+=16){
   for(let k=0;k<3;k++){verts[j+k]=pos[8*i+k]/2000;verts[j+3+k]=normal[j+6+k]/127;verts[j+6+k]=rgb[j+9+k]}
   verts[j+9]=rgb[j+12]/255;verts[j+10]=rgb[j+13]/255;verts[j+11]=rgb[j+14]/255;verts[j+12]=rgb[j+15]/255;
  }
  let faces=new Uint16Array(b.buffer,8+n*16,nface*3);
  return cache[id]={n,verts,faces,screen:new Float32Array(8*n)};
 }
 function render(id,mat,z,span,sx,sy,dx,dy,highlight,opacity,active){
  let W=canvas.width,H=canvas.height;
  let res=Math.min(1,Math.sqrt((active?330000:1300000)/(W*H)));
  W=Math.max(1,Math.round(W*res));H=Math.max(1,Math.round(H*res));
  if(!target||layer.width!==W||layer.height!==H){
   layer.width=W;layer.height=H;target=ctx.createImageData(W,H);depth=new Float32Array(W*H);
   inDepth=new Float32Array(W*H);intern=new Uint8ClampedArray(W*H*4)
  }
  let out=target.data;
  const dist=span*2.917,straight=(1+dx)*W*.5,up=(1-dy)*H*.5;
  function scan(mesh,part,values,Z){
   const {n,verts:v,faces:f,screen:k}=mesh;
   for(let i=0,e=0,a=0;i<n;i++,e+=16,a+=8){
    let x=v[e],y=v[e+1],r=v[e+2]-z;
    const x0=mat[0]*x+mat[3]*y+mat[6]*r,y0=mat[1]*x+mat[4]*y+mat[7]*r,z0=mat[2]*x+mat[5]*y+mat[8]*r,bz=1-z0/dist;
    k[a]=straight+sx*.5*W*x0/bz;k[a+1]=up-sy*.5*H*y0/bz;k[a+2]=z0;
    x=v[e+3];y=v[e+4];r=v[e+5];
    let nx=mat[0]*x+mat[3]*y+mat[6]*r,ny=mat[1]*x+mat[4]*y+mat[7]*r,nz=mat[2]*x+mat[5]*y+mat[8]*r;
    const path=v[e+12],ao=v[e+11],metal=v[e+10],rough=v[e+9];
    let nv=Math.max(0,Math.min(1,nz-(x0*nx+y0*ny)/(bz*dist)));
    let key=Math.max(0,-nx*.571+ny*.64+nz*.53+.23)*.67;
    let fill=Math.max(0,nx*.90+ny*.29+nz*.29+.18)*.27;
    let bounce=Math.max(0,-ny*.81+nz*.45+.2)*.17;
    let rim=Math.max(0,ny*.81-nz*.52+nx*.2)**2+.78*Math.max(0,-nx*.81-nz*.55)**2;
    let ambient=.155+key+fill+bounce+rim;
    let tone=Math.sqrt(ambient*.796)*ao;
    let edge=(1-nv)**4;
    let a0=1.0/(rough*rough+.014);
    let l0=Math.min(1,Math.max(0,-nx*.326+ny*.384+nz*.863));
    let l1=Math.min(1,Math.max(0,nx*.566+ny*.196+nz*.799));
    let l2=Math.min(1,Math.max(0,ny*.856+nz*.482+nx*.185));
    let l3=Math.min(1,Math.max(0,-nx*.224+ny*.115+nz*.968));
    let spec=(1.7*l0**(a0*4)+2.4*l1**(a0*5)+3.1*l2**(a0*4)+1.52*l3**(a0*8))*ao;
    let extra=(spec*24+edge*51+4)*ao;
    let R=v[e+6]*tone+extra+6*bounce-4*rim,G=v[e+7]*tone+extra,B=v[e+8]*tone+extra+11*rim+9*fill-10*bounce;
    if(metal>.01){
     let silver=(48+spec*66+(ny*.52+.50)*29+edge*135+23*Math.sin(9*nx+7*ny)+18*key)*ao;
     R+=(silver-R)*metal;G+=(silver*1.056-G)*metal;B+=(silver*1.107-B)*metal;
    }
    if(highlight&&path>.01){
     let f=path*.77;R+=(75*tone-R)*f;G+=(226*tone-G)*f;B+=(219*tone-B)*f
    }
    let alpha=1;
    if(part===2&&path<.46){
     if(opacity<=0)alpha=0;
     else alpha=Math.min(1,opacity+edge*.75+.048*spec);
     let v0=Math.max(0,.85-opacity);
     R+=(143+extra-R)*v0;G+=(189+extra-G)*v0;B+=(218+extra-B)*v0;
    }
    if(part===1){R+=31*ao;G+=6;B+=7}
    k[a+3]=Math.min(255,R);k[a+4]=Math.min(255,G);k[a+5]=Math.min(255,B);k[a+6]=alpha*255;k[a+7]=path;
   }
   for(let i=0;i<f.length;i+=3){
    const p=f[i]*8,q=f[i+1]*8,r=f[i+2]*8;
    if(part===3 && (k[p+7]+k[q+7]+k[r+7])<1.38)continue;
    let x=k[p],y=k[p+1],u=k[q],t=k[q+1],X=k[r],Y=k[r+1];
    const ix=u-x,iy=t-y,jx=X-x,jy=Y-y,d=ix*jy-iy*jx;
    if(d>=-1e-6)continue;
    let xmin=Math.max(0,Math.ceil(Math.min(x,u,X)-.5)),xmax=Math.min(W-1,Math.floor(Math.max(x,u,X)-.5));
    let ymin=Math.max(0,Math.ceil(Math.min(y,t,Y)-.5)),ymax=Math.min(H-1,Math.floor(Math.max(y,t,Y)-.5));
    const inc1=jy/d,inc2=-iy/d;
    for(let yy=ymin;yy<=ymax;yy++){
     let a=((xmin+.5-x)*jy-(yy+.5-y)*jx)/d,b=((yy+.5-y)*ix-(xmin+.5-x)*iy)/d;
     let idx=yy*W+xmin;
     for(let xx=xmin;xx<=xmax;xx++,idx++,a+=inc1,b+=inc2){
      let c=1-a-b;if(a<-.00003||b<-.00003||c<-.00003)continue;
      let cur=k[p+2]*c+k[q+2]*a+k[r+2]*b;
      if(cur<=Z[idx])continue;
      Z[idx]=cur;
      let j=idx*4;
      for(let l=0;l<4;l++)values[j+l]=k[p+3+l]*c+k[q+3+l]*a+k[r+3+l]*b;
     }
    }
   }
  }
  depth.fill(-1e4);out.fill(0);
  if(id===5){
   let shell=data(5);
   scan(shell,2,out,depth);inDepth.fill(-1e4);intern.fill(0);
   scan(data(6),1,intern,inDepth);scan(shell,3,intern,inDepth);
   for(let n=0,j=0;n<W*H;n++,j+=4){
    if(inDepth[n]<-1e3)continue;
    let a=depth[n]>inDepth[n]+.008?out[j+3]/255:0;
    for(let k=0;k<3;k++)out[j+k]=out[j+k]*a+intern[j+k]*(1-a);
    out[j+3]=255;
   }
  }else scan(data(id),0,out,depth);
  ctx.putImageData(target,0,0);
 }
 return{render,layer}
}

let opacity=.17,texture,frame,disposed=false,highlight=false,compare=false,spin=false,gl,program,buf=[],loc={},w,h,dpr=1;
const deg=Math.PI/180, PI=Math.PI, clamp=(v,l,r)=>Math.max(l,Math.min(r,v)),turn=x=>((x%360)+540)%360-180;
const initial=[[-4,19,-2.90,25.8],[24,67,3.1,16.5],[70,27,2.4,16.8],[42,60,3.52,16.9],[-26,69,3.3,16.6],[-6,12,-2.97,25.72]];
initial[7]=initial[0];
const presets=[[-4,18,-2.88,26.3],[180,90,3.9,15.04],[0,0,-2.82,25.83],[90,0,-2.91,25.92],[180,0,-2.91,25.84],[-90,0,-2.91,25.92]];
let pose=initial[choice].slice(),zoom=1,offset=[0,0],selectedView=0,anim=null,scheduled=false,prev=0;
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let soft=null;
function init(){
 gl=canvas.getContext('webgl',{antialias:true,alpha:true,premultipliedAlpha:true,depth:true,preserveDrawingBuffer:true});
 if(!gl)throw Error('WebGL');
 program=gl.createProgram();
 function attach(s,t){
  const a=gl.createShader(t);gl.shaderSource(a,s);gl.compileShader(a);
  if(!gl.getShaderParameter(a,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(a));
  gl.attachShader(program,a);gl.deleteShader(a);
 }
 attach(VS,gl.VERTEX_SHADER);attach(FS,gl.FRAGMENT_SHADER);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
 for(let k of ['U','sc','pivot','shift','dist','mark','mode','noiseMap','light','alphaTooth'])loc[k]=gl.getUniformLocation(program,k);
 for(let k of ['position','normal','albedo','extras']){loc[k]=gl.getAttribLocation(program,k);gl.enableVertexAttribArray(loc[k])}
 const tex=texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
 let a=new Uint8Array(256*256*4),r=8340217;
 for(let i=0;i<a.length;i++){r=(Math.imul(r,1664525)+1013904223)>>>0;a[i]=r>>>24}
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,a);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.uniform1i(loc.noiseMap,0);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
}
function loadGeometry(id){
 if(buf[id])return buf[id];
 const b=bytes[id];
 const [n,f]=new Uint32Array(b.buffer,0,2);
 const vb=gl.createBuffer(),eb=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,b.subarray(8,8+16*n),gl.STATIC_DRAW);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,eb);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,b.subarray(8+16*n),gl.STATIC_DRAW);
 return buf[id]={vb,eb,count:f*3};
}
function draw(id,mode){
 let obj=loadGeometry(id);
 gl.uniform1i(loc.mode,mode);gl.bindBuffer(gl.ARRAY_BUFFER,obj.vb);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,obj.eb);
 gl.vertexAttribPointer(loc.position,3,gl.SHORT,false,16,0);gl.vertexAttribPointer(loc.normal,3,gl.BYTE,true,16,6);gl.vertexAttribPointer(loc.albedo,4,gl.UNSIGNED_BYTE,true,16,9);gl.vertexAttribPointer(loc.extras,3,gl.UNSIGNED_BYTE,true,16,13);
 gl.drawElements(gl.TRIANGLES,obj.count,gl.UNSIGNED_SHORT,0);
}
function paint(){
 if(disposed||!w||!h)return;
 let id=compare?0:choice;
 const [aa,tt,z,span]=pose;
 const A=aa*deg,T=tt*deg,ca=Math.cos(A),sa=Math.sin(A),ct=Math.cos(T),st=Math.sin(T);
 const mat=[-ca,-st*sa,ct*sa,sa,-st*ca,ct*ca,0,ct,st];
 const gutter=10, ox=0;
 const size=Math.max(100,Math.min(w,h)-18)/span*zoom;
 if(soft){
  soft.render(id,mat,z,span,2*size/w,2*size/h,ox+2*offset[0]/w,(10-gutter)/h-2*offset[1]/h,highlight&&!compare,opacity,spin||anim||pts.size);
  return;
 }
 gl.viewport(0,0,canvas.width,canvas.height);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.uniformMatrix3fv(loc.U,false,new Float32Array(mat));
 gl.uniform2f(loc.sc,2*size/w,2*size/h);
 gl.uniform3f(loc.pivot,0.,0.,z);
 gl.uniform2f(loc.shift,ox+2*offset[0]/w,(10-gutter)/h-2*offset[1]/h);
 gl.uniform1f(loc.dist,span*2.917);
 gl.uniform1f(loc.alphaTooth,opacity);
 gl.uniform1f(loc.light,1.00);gl.uniform1f(loc.mark,(highlight&&!compare)?1.:0.);
 gl.disable(gl.BLEND);gl.depthMask(true);gl.cullFace(gl.BACK);
 if(id===5){
  draw(6,3);draw(5,1);
  gl.enable(gl.BLEND);gl.depthMask(false);
  if(opacity>0){gl.cullFace(gl.FRONT);draw(5,2);gl.cullFace(gl.BACK);draw(5,2)}
  gl.depthMask(true);gl.disable(gl.BLEND);
 }else draw(id,0);
}
function resize(){
 if(disposed)return;
 w=canvas.clientWidth;h=canvas.clientHeight;
 dpr=Math.min(2.1,window.devicePixelRatio||1,2190/Math.max(1,w,h));
 let W=Math.max(1,Math.round(w*dpr)),H=Math.max(1,Math.round(h*dpr));
 if(canvas.width!=W||canvas.height!=H){canvas.width=W;canvas.height=H}
 render();
}
function render(){
 if(!disposed&&!scheduled){scheduled=true;frame=requestAnimationFrame(loop)}
}
function loop(now){
 scheduled=false;if(disposed||document.hidden){prev=0;return}
 if(anim){
  let t=clamp((now-anim.ts)/anim.period,0,1),s=t*t*(3-2*t);
  pose=anim.from.map((a,i)=>a+(anim.goal[i]-a)*s);
  zoom=anim.zoom+(1-anim.zoom)*s;
  offset=anim.offset.map(x=>x*(1-s));
  if(t>=1)anim=null;
 }else if(spin){let dt=prev?Math.min(70,now-prev):0;pose[0]=turn(pose[0]+dt*.023)}
 prev=now;
 try{paint()}catch{fail();return}
 if(spin||anim)render();else update();
}

function update(){
 onChange({spin,selectedView,zoom,highlight,compare});
}
function go(view,instant=false){
 spin=false;selectedView=view;const goal=(view<0?initial[choice]:presets[view]).slice();
 goal[0]=pose[0]+turn(goal[0]-pose[0]);goal[1]=pose[1]+turn(goal[1]-pose[1]);
 if(instant || motion.matches){pose=goal;zoom=1;offset=[0,0];anim=null}
 else anim={ts:performance.now(),period:455,from:pose.slice(),goal,zoom,offset:offset.slice()};
 update();render()
}
function free(){
 anim=null;spin=false;selectedView=-1;prev=0;
}
function auto(){

 spin=!spin;anim=null;prev=0;
 if(!motion.matches && spin && selectedView<0 && Math.abs(pose[2])<4.6 && pose[2]>1 && zoom===1 && !offset[0] && !offset[1]){
  const target=[19,56,26,47,56,12,19,19][choice];
  const goal=[pose[0]+19,pose[1]+turn(target-pose[1]),-2.47,26.7];
  anim={ts:performance.now(),period:790,from:pose.slice(),goal,zoom,offset:offset.slice()};
 }
 selectedView=-1;
 update();render()
}
function rescale(f,cx=0,cy=0){
 const t=clamp(zoom*f,.63,4.8);
 offset=[offset[0]*t/zoom+(1-t/zoom)*cx,offset[1]*t/zoom+(1-t/zoom)*cy];
 zoom=t;anim=null;update();render();
}
const pts=new Map();
const events=new AbortController(), options={signal:events.signal};
function segment(){
 let p=Array.from(pts.values()),a=p[0],b=p[1]||a;
 return [(a[0]+b[0])*.5,(a[1]+b[1])*.5,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))];
}
canvas.onpointerdown=e=>{
 canvas.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);free();update();
};
canvas.onpointermove=e=>{
 if(!pts.has(e.pointerId))return;
 let a=segment();pts.set(e.pointerId,[e.clientX,e.clientY]);let b=segment();
 let dx=b[0]-a[0],dy=b[1]-a[1];
 if(pts.size>1||e.shiftKey||e.buttons===2){
  if(pts.size>1){
   const r=canvas.getBoundingClientRect();rescale(b[2]/a[2],a[0]-r.left-w/2,a[1]-r.top-h/2)
  }
  offset[0]=clamp(offset[0]+dx,-w*1.6,w*1.6);
  offset[1]=clamp(offset[1]+dy,-h*1.8,h*1.8)
 }else{
  const k=250/Math.min(w,h)/Math.sqrt(zoom);
  pose[0]=turn(pose[0]+dx*k);pose[1]=turn(pose[1]+dy*k);
 }
 render();
};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{pts.delete(e.pointerId);if(soft)render()};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.ondblclick=e=>{if(zoom>1.3)go(-1);else rescale(1.95,e.offsetX-w/2,e.offsetY-h/2)};
canvas.addEventListener('wheel',e=>{e.preventDefault();rescale(Math.exp(-clamp(e.deltaY,-180,180)*.0016),e.offsetX-w/2,e.offsetY-h/2)},{...options,passive:false});

function toggleHighlight(){highlight=!highlight;update();render()}
function toggleCompare(){compare=!compare;update();render()}
function key(e){
 if(e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key===' '){e.preventDefault();auto()}
 if(/^[rR]$/.test(e.key))go(-1);
 if(/^[cC]$/.test(e.key)&&choice)toggleCompare();
 if(e.key==='+'||e.key==='=')rescale(1.2);
 if(e.key==='-')rescale(.83);
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();free();pose[0]=turn(pose[0]+(e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0));pose[1]=turn(pose[1]+(e.key==='ArrowDown'?10:e.key==='ArrowUp'?-10:0));update();render()
 }
}
function pause(){free();update();render()}
function dispose(){
 if(disposed)return;
 disposed=true;cancelAnimationFrame(frame);observer?.disconnect();events.abort();
 canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onlostpointercapture=null;
 canvas.onpointercancel=canvas.oncontextmenu=canvas.ondblclick=null;
 soft?.layer.remove();canvas.style.opacity='';
 if(gl&&!gl.isContextLost()){
   for(const pair of buf)if(pair){gl.deleteBuffer(pair.vb);gl.deleteBuffer(pair.eb)}
   if(texture)gl.deleteTexture(texture);
   if(program)gl.deleteProgram(program);
 }
}
function fail(){dispose();onFailure()}
const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):null;
canvas.addEventListener('keydown',key,options);
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail()},options);
document.addEventListener('visibilitychange',()=>{prev=0;render()},options);
window.addEventListener('resize',resize,options);
try{init()}catch{
 try{soft=softwareRenderer()}catch{dispose();throw Error('No hay contexto de dibujo')}
}
go(startView,true);resize();observer?.observe(canvas);
return {go,auto,pause,rescale,toggleCompare,toggleHighlight,dispose,
  setOpacity(value){opacity=value;render()}};
}
