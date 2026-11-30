#version 330
uniform float time,bass,mid,high,hit,accent,age,progress,number,morph;
uniform int scene,previous,section;
uniform vec2 resolution;
uniform sampler2D glyph,oldglyph,lineglyph,oldlineglyph;
in vec2 uv;out vec4 frag;
const float PI=3.14159265359;
mat2 rotate(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
float hash(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
float sd(vec2 q){
 vec2 c=clamp(q,0.,1.);
 float blend=smoothstep(0.,1.,morph);
 float d=texture(glyph,c).r;
 if(blend<.999)d=mix(texture(oldglyph,c).r,d,blend);
 return d+length(q-c);
}
float lineSD(vec2 q){
 vec2 c=clamp(q,0.,1.);
 float blend=smoothstep(0.,1.,morph);
 float d=texture(lineglyph,c).r;
 if(blend<.999)d=mix(texture(oldlineglyph,c).r,d,blend);
 return d+length((q-c)*vec2(8.,1.));
}
float solid(float d){float aa=max(fwidth(d)*.75,.00035);return 1.-smoothstep(-aa,aa,d);}
float sineInk(float x){float aa=max(fwidth(x),.018);return smoothstep(-aa,aa,sin(x));}
vec2 flow(vec2 q,float t,float amount){
 q+=amount*vec2(sin(q.y*6.2+t*1.25),cos(q.x*5.4-t*.9));
 q+=amount*.42*vec2(sin(q.y*13.-t*.7),sin(q.x*12.+t*.8));
 return q;
}
// These contours are distances from actual letter edges; there is no picture under the text.
float carved(float d,vec2 p,float t,float density){
 float rings=sineInk(d*density-t*2.7+.35*sin(p.y*4.+t));
 float body=solid(d+.003*sin(p.x*21.+t));
 float inner=sineInk(d*210.+t*.7);
 float surface=mix(.06+.90*rings,.06+.87*inner,body*.72);
 float edge=1.-smoothstep(.0015,.004,abs(d));
 return mix(surface,.98,edge*.72);
}
float liquid(vec2 p,float t){
 float resolve=.35+.65*accent;
 vec2 q=rotate(.07*sin(t*.9))*p;
 q=flow(q,t,.11-.055*resolve);
 q.y*=.79;q.x*=1.+.14*sin(q.y*5.-t*.6);
 float d=sd(q*1.12+.5);
 return carved(d,p,t,175.+20.*sin(t*.6));
}
float tunnel(vec2 p,float t){
 vec2 q=rotate(.15*sin(t*.7))*p;
 q+=vec2(.025*sin(t*.8),.05*cos(t*.6));
 float r=max(length(q),.009);float a=atan(q.y,q.x);
 float depth=-log(r)*1.65+t*.8;
 float tw=a/(2.*PI)*2.+.10*sin(depth*.8-t*.4);
 vec2 s=vec2(fract(tw),fract(depth));
 s.y=.5+(s.y-.5)*1.24;
 float d=lineSD(s);
 float v=carved(d*.105,p,t,210.);
 float frame=pow(.5+.5*cos(depth*2.*PI),25.);
 v=mix(v,.96,frame*.6);
 return v*(.28+.72*smoothstep(.015,.26,r));
}
float room(vec2 p,float t){
 vec2 q=rotate(.15*sin(t*.6))*flow(p,t,.025);
 float r=max(abs(q.x),abs(q.y)*.65)+.007;
 float z=-log(r)*1.32+t*.65;
 float wall;
 if(abs(q.x)>abs(q.y)*.65)wall=q.y/abs(q.x)*.325+.5;
 else wall=q.x/(abs(q.y)*.65)*.5+.5;
 vec2 st=vec2(fract(wall),fract(z));
 st.y=.5+(st.y-.5)*1.08;
 float d=lineSD(st);
 float type=solid(d);
 float panel=step(.5,fract(z*.5));
 float ink=mix(type,1.-type,panel);
 float contour=sineInk(d*60.-t*2.);
 ink=mix(ink,contour,.15);
 return (.03+.94*ink)*(.35+.65*smoothstep(.03,.48,r));
}
float skin(vec2 p,float t){
 vec2 q=flow(p,t,.14-.05*accent);
 q=rotate(.2*sin(t*.4))*q;
 q.y*=1.+.18*cos(q.x*7.+t);
 vec2 tile=fract(q*vec2(1.23,.85)+.5);
 float d=sd(tile);
 float v=carved(d,q,t,240.);
 float shift=sin(q.y*8.+t*.3)*.018;
 float duplicate=solid(sd(fract(q*vec2(1.23,.85)+.5+vec2(shift,.014))));
 return mix(v,1.-v,duplicate*.38);
}
float ribbons(vec2 p,float t){
 vec2 q=rotate(.12*sin(t*.8))*p;
 float result=.02;float nearest=1.;
 for(int i=-4;i<=4;i++){
  float j=float(i);
  float cy=j*.22+sin(q.x*4.+t*1.0+j*.75)*.105;
  float thick=.15+.035*sin(t*.6+j+q.x*2.);
  float y=(q.y-cy)/thick;
  float dist=abs(y)-.51;nearest=min(nearest,abs(q.y-cy));
  vec2 st=vec2(fract((q.x+.5)*.90+t*.11+j*.12),y+.5);
  st.x+=.024*sin(st.y*5.+t);
  float d=lineSD(st);
  float pattern=solid(d);
  float side=mod(j+4.,2.);
  float fabric=mix(.95-.9*pattern,.05+.9*pattern,side);
  float m=1.-smoothstep(-.012,.012,dist);
  result=mix(result,fabric,m);
 }
 float wave=sineInk(nearest*220.+t*2.);
 return mix(result,wave,.13);
}
float globe(vec2 p,float t){
 vec2 q=rotate(.26*sin(t*.45))*p;
 q.y+=.10*sin(q.x*3.+t*.55);
 float rr=.43+.025*sin(t*.9);float r=length(q);
 vec2 outside=flow(q,t,.05);
 float bg=carved(sd(fract(outside*1.4+.5)),q,t,210.)*.30;
 if(r<rr){
  vec3 n=vec3(q/rr,sqrt(max(.0,1.-r*r/(rr*rr))));
  float lon=atan(n.x,n.z)/PI;
  float lat=asin(n.y)/PI;
  vec2 st=vec2(fract(lon*1.15+t*.12+.5),fract(lat*3.+.5));
  float d=lineSD(st);float v=solid(d);
  v=mix(v,1.-v,step(.5,fract(lat*1.5+.25)));
  return (.04+.94*v)*(.45+.55*n.z);
 }
 float orbit=sineInk((r-rr)*120.-t*3.);
 return mix(bg,orbit*.95,exp(-(r-rr)*5.));
}
float serpent(vec2 p,float t){
 vec2 q=p;
 q.x+=.19*sin(q.y*4.5-t*1.2);
 q.y+=.045*sin(q.x*11.+t);
 float row=floor((q.y+.9)*3.8);
 vec2 st=vec2(fract((q.x+.5)*1.05+row*.18+t*.10),fract((q.y+.9)*3.8));
 float d=lineSD(st);
 float v=carved(d*.1,q,t,380.);
 return v;
}
float mandala(vec2 p,float t){
 vec2 q=p-vec2(.03*sin(t*.7),.03*cos(t*.7));
 float r=length(q);float a=atan(q.y,q.x);
 float twist=a+.45*sin(r*6.-t*.8);
 float depth=r*2.7-t*.14;
 vec2 st=vec2(fract(twist/(2.*PI)*3.+t*.04),fract(depth));
 float d=lineSD(st);
 float v=carved(d*.13,q,t,230.);
 // Small concentric throats inherit the exact same letter contours.
 return v*(.4+.6*smoothstep(.015,.16,r));
}
float optical(vec2 p,float t){
 vec2 q=flow(p,t,.035);
 q.x=sign(q.x)*pow(abs(q.x)*2.,1.15+.42*sin(t*.55))*.5;
 q.y+=.10*sin(q.x*5.+t);
 vec2 tile=vec2(fract(q.x*1.35+.5),fract(q.y*.9+.5));
 float d=sd(tile);
 float cells=sineInk((q.y+sin(q.x*2.-t)*.22)*43.);
 float core=solid(d);
 float distanceWaves=sineInk(d*290.-t*4.);
 return mix(cells,distanceWaves,.66)*(1.-core)+core*(1.-cells);
}
float recursion(vec2 p,float t){
 // The entire lyric and its contour field share one folding membrane.
 vec2 q=rotate(.12*sin(t*.6))*p;
 float crease=.11*sin(q.y*5.-t*1.1);
 q.x=(q.x+crease)/(1.+.28*sin(q.y*3.4+t*.7));
 q.y=q.y*.74+(.10-.065*accent)*sin(q.x*6.+t*.8);
 q=flow(q,t,.035);
 float d=sd(q*1.22+.5);
 float v=carved(d,p,t,190.);
 float light=.77+.23*cos(q.x*6.+q.y*3.-t*.5);
 return v*light;
}
float world(vec2 p,float t,int m){
 if(m==0)return liquid(p,t);
 if(m==1)return tunnel(p,t);
 if(m==2)return room(p,t);
 if(m==3)return skin(p,t);
 if(m==4)return ribbons(p,t);
 if(m==5)return globe(p,t);
 if(m==6)return serpent(p,t);
 if(m==7)return mandala(p,t);
 if(m==8)return optical(p,t);
 return recursion(p,t);
}
void main(){
 float t=time;
 vec2 p=(uv-.5)*vec2(1.,16./9.);
 p/=1.+.035*hit+.025*accent;
 p=rotate(.009*sin(t*4.))*p;
 float v=world(p,t,scene);
 // Forms dissolve through one another at line changes; no caption layer exists.
 if(previous!=scene&&morph<1.){
  float ring=smoothstep(0.,1.,morph);
  float prev=world(p*(1.+ring*.28),t,previous);
  float w=smoothstep(-.18,.18,ring*1.6-length(p));
  v=mix(prev,v,w);
 }
 float phase=fract((t+.33)*99./60.);
 float negative=1.-smoothstep(.065,.070,phase);
 if(section>=12&&section<20&&mod(floor((t+.33)*99./60.),4.)>0.)negative=0.;
 v=mix(v,1.-v,negative);
 v=clamp(v+(hash(uv*resolution+floor(t*12.))-.5)*.009,0.,1.);
 frag=vec4(v,v,v,1.);
}
