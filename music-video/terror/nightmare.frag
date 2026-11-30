#version 330
uniform float time;
uniform float bass;
uniform float mid;
uniform float high;
uniform float hit;
uniform float age;
uniform float number;
uniform int mode;
uniform int treatment;
uniform vec2 resolution;
uniform sampler2D lyric;
uniform sampler2D face;
in vec2 uv;
out vec4 frag;
const float PI=3.14159265359;
mat2 turn(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float sig(float x){return smoothstep(-.03,.03,x);}
float stripes(float x,float aa){return smoothstep(-aa,aa,sin(x));}
float radial(vec2 p,float t){
 float r=max(.025,length(p));float a=atan(p.y,p.x);
 float twist=a+1.7*sin(t*.35)+.35*sin(log(r)*3.-t);
 float rings=sin(log(r)*21.-t*8.+2.3*sin(a*7.+t));
 float cells=sin(twist*12.+2.7/r*.045)*rings;
 float v=smoothstep(-.07,.07,cells)*.82;
 v+=.10*pow(max(0.,cos(twist*24.+log(r)*11.+t)),10.);
 return v*smoothstep(.015,.125,r);
}
float corridor(vec2 p,float t){
 vec2 q=turn(.23*sin(t*.45)+sin(length(p)*4.-t*.4)*.10)*p;
 q+=.012*vec2(sin(q.y*15.+t),cos(q.x*13.-t));float a=atan(q.y,q.x);
 float edge=max(abs(q.x),abs(q.y)*.82)+.005;
 float depth=-log(edge)*2.3+t*1.4;
 float panel=abs(sin(depth*4.8+sin(a*4.)*.12));
 float rails=abs(sin(a*8.+sin(depth)*.17));
 float v=(1.-smoothstep(.03,.10,panel))*.95;
 v=max(v,(1.-smoothstep(.012,.045,rails))*.65);
 float check=sig(sin(a*12.)*sin(depth*8.));
 v+=check*.13;
 return v*smoothstep(.0,.1,edge);
}
float fluid(vec2 p,float t){
 vec2 z=p*3.;
 z+=vec2(sin(z.y*2.3+t*.82),cos(z.x*1.9-t*.7))*.48;
 for(int i=0;i<3;i++){
  z=turn(.44+float(i)*.14)*z;
  z+=.28*vec2(sin(z.y*3.4+t),sin(z.x*2.9-t*.76));
 }
 float a=sin(z.x*12.+sin(z.y*3.)*2.+t)*cos(z.y*11.-t*.3);
 float v=smoothstep(-.055,.055,a);
 return v;
}
float shards(vec2 p,float t){
 vec2 z=p;float acc=0.;
 for(int i=0;i<5;i++){
  z=abs(turn(t*.055+.43)*z);
  z=z*1.58-vec2(.56,.43);
  float edge=min(abs(z.x),abs(z.y));
  acc+=exp(-edge*70.)*pow(.71,float(i));
 }
 return min(1.,acc);
}
float tendrils(vec2 p,float t){
 vec2 q=p;
 q.x+=.075*sin(q.y*6.+t*.73);q.y+=.08*cos(q.x*7.-t*.55);
 float a=atan(q.y,q.x);float r=length(q);
 float waves=a*19.+sin(r*9.-t*.6)*2.+sin(a*5.+t)*.7;
 float thin=pow(.5+.5*cos(waves),18.);
 float weave=pow(.5+.5*cos(r*100.+sin(a*13.)*4.-t*4.),13.);
 return clamp(thin*.73+weave*.45,0.,1.);
}
float facefield(vec2 p,float t,float ghost){
 vec2 q=p;
 q.y+=.03*sin(t*.7+q.x*3.);
 q.x*=1.+.12*sin(q.y*5.+t);
 q.x+=.035*sin(q.y*17.-t*1.2)*ghost;
 q=turn(.04*sin(t*.8))*q;
 vec2 fuv=q*vec2(.8,.48)+vec2(.5,.5);
 float f=texture(face,clamp(fuv,0.,1.)).r;
 f*=step(0.,fuv.x)*step(fuv.x,1.)*step(0.,fuv.y)*step(fuv.y,1.);
 float veins=tendrils(p*1.1,t);
 float halo=exp(-pow((length(p*vec2(.9,.8))-.37)*8.,2.));
 return clamp(f*1.13+veins*.18+halo*.035,0.,1.);
}
float gettype(vec2 q){return texture(lyric,q).r*step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);}
void main(){
 float t=time;

 vec2 p=(uv-.5)*vec2(1.,16./9.);
 float punch=1.+.105*hit+.10*exp(-age*8.);
 vec2 cam=p/punch;
 cam=turn(.015*sin(t*4.))*cam;
 float cut=exp(-age*11.);
 float slice=step(.975,hash(vec2(floor(uv.y*35.),floor(t*7.))))*(.018+.06*cut);
 cam.x+=slice*sin(t*37.);
 float r=length(cam),ang=atan(cam.y,cam.x);
 float v=0.;
 if(mode==0)v=radial(cam,t*.75);
 if(mode==1)v=facefield(cam,t,1.);
 if(mode==2)v=fluid(cam,t*.73);
 if(mode==3)v=corridor(cam,t);
 if(mode==4)v=shards(cam*1.8,t)*.83+tendrils(cam,t)*.12;
 if(mode==5)v=tendrils(cam,t);
 if(mode==6){
  vec2 z=cam;float n=6.;
  float phi=abs(mod(atan(z.y,z.x)+t*.12,PI*2./n)-PI/n);
  z=vec2(cos(phi),sin(phi))*length(z);
  v=facefield(z*2.-vec2(.30,0.),t,1.)*.92;
  v=max(v,radial(cam,t)*.22);
 }
 if(mode==7){
  vec2 q=cam;q.x+=sin(q.y*21.+t*1.7)*.055;q.y*=1.+.3*hit;
  v=facefield(q,t,.7);
  float jaw=exp(-pow(q.x*5.,2.))*exp(-pow((q.y-.32)*3.,2.));
  v=max(v,tendrils(cam,t)*.30*jaw);
 }
 // Bursts of polarity follow the 99 BPM beat. One cycle per beat.
 float beatPhase=fract((t+.33)*99./60.);
 float polarity=1.-smoothstep(.07,.125,beatPhase);
 if(t>28.76 && t<48.15)polarity*=.42;
 v=mix(v,1.-v,polarity*.91);
 // Grain, slight burn at the margins, and a wavering CRT scan texture.
 float vignette=1.-.48*smoothstep(.34,1.04,r);
 v*=vignette;
 if(mode==1||mode==7){v=mix(v,smoothstep(.06,.42,v),.63);}
 float dip=1.-.20*exp(-age*25.);v*=dip;
 v=v*.92+.018*sin(uv.y*resolution.y*PI*.82)+
   (hash(uv*resolution+floor(t*12.))-0.5)*.035;
 // Typography is a moving surface inside the image.
 vec2 q=(uv-vec2(.5,.52+.035*sin(number*.7)))*vec2(1.,16./9.);
 float intro=exp(-age*9.);
 q=turn((treatment==2?-.055:.022)*sin(number*.74)+intro*.075)*q;
 float sc=.94+.035*sin(t*.78)+.06*hit+intro*.20;
 q/=sc;
 if(treatment==1){q.x+=sin(q.y*28.+t*3.)*(.002+.009*intro);}
 if(treatment==2){q.y+=sin(q.x*7.+t*.8)*.022;}
 if(treatment==3){q.x*=1.+.15*sin(q.y*8.+t);q.y+=sin(q.x*11.-t*.4)*.018;}
 vec2 tu=q/vec2(.94,.58)+.5;
 float split=step(.6,fract(tu.y*6.))*intro*.10;
 tu.x+=split;
 float letters=gettype(tu);
 float border=0.;
 vec2 d=vec2(.0038,.0065);
 border=max(border,gettype(tu+vec2(d.x,0)));
 border=max(border,gettype(tu-vec2(d.x,0)));
 border=max(border,gettype(tu+vec2(0,d.y)));
 border=max(border,gettype(tu-vec2(0,d.y)));
 // A faint ghost is swallowed by the tunnel behind the readable foreground.
 vec2 echo=(tu-.5)*(1.15+.15*sin(t*1.1))+.5;
 float duplicate=gettype(echo)*.17*(1.-letters);
 v=mix(v,1.-v,duplicate);
 float scratch=noise(vec2(tu.x*130.,tu.y*380.)+number*3.);
 float distressed=letters*(.90+.10*step(.13,scratch));
 v=mix(v,.025,border*.93);
 v=mix(v,.97,distressed);
 // Thin contact-print ghosts at top and bottom move through the surrounding field.
 if(treatment==2||treatment==3){
  vec2 far=vec2(tu.x*1.65-.325,tu.y*1.8+sin(t*.8)*.05);
  far.y-=floor(far.y);
  float ink=gettype(far)*.16*(1.-border)*smoothstep(.21,.39,abs(q.y));
  v=mix(v,1.-v,ink);
 }
 v=clamp(v,0.,1.);
 frag=vec4(v,v,v,1.);
}
