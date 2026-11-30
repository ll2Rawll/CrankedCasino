#version 330
uniform float time,bass,mid,high,hit,accent,age,progress,number,morph;
uniform int scene,previous,section;
uniform vec2 resolution;
uniform sampler2D glyph,oldglyph,lineglyph,oldlineglyph;
in vec2 uv;out vec4 frag;
const float PI=3.14159265359;
float inkCoord;
float inkStrength;
float negative;
float wordAlpha;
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
 inkCoord=d*density*.095+.09*sin(p.y*3.+t*.35)+t*.045;
 inkStrength=.86;
 float rings=sineInk(d*density-t*2.7+.35*sin(p.y*4.+t));
 float body=solid(d+.003*sin(p.x*21.+t));
 wordAlpha=solid(d);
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
 inkCoord=z*.27+wall*.30+d*.4;inkStrength=.87;
 float type=solid(d);wordAlpha=type;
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
 wordAlpha=max(wordAlpha,duplicate);
 return mix(v,1.-v,duplicate*.38);
}
float ribbons(vec2 p,float t){
 vec2 q=rotate(.12*sin(t*.8))*p;
 float result=.02;float nearest=1.;wordAlpha=0.;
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
  if(m>.2){inkCoord=st.x*.8+j*.16+t*.04;inkStrength=.92;}
  result=mix(result,fabric,m);wordAlpha=mix(wordAlpha,pattern,m);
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
  float d=lineSD(st);float v=solid(d);wordAlpha=v;
  inkCoord=lon*.6+lat*1.2+t*.07;inkStrength=.92;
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
 float core=solid(d);wordAlpha=core;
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
float helix(vec2 p,float t){
 // Two lyric-bearing ribbons exchange front and back at every crossing.
 vec2 q=rotate(.16*sin(t*.38))*p;
 float cycle=q.y*5.8+t*1.45;
 float background=carved(sd(fract(flow(q,t,.045)*1.25+.5)),q,t,230.)*.18;
 float v=background;
 for(int k=0;k<2;k++){
  float back=cos(cycle)>0.?-1.:1.;
  float side=k==0?back:-back;
  float z=side*cos(cycle);
  float center=side*.225*sin(cycle);
  float width=.105+.025*z;
  float x=(q.x-center)/width;
  vec2 st=vec2(fract(q.y*.75-t*.14+(side+1.)*.17),x*.5+.5);
  float d=lineSD(st);
  float mask=1.-smoothstep(.96,1.,abs(x));
  float ink=solid(d);
  float sheen=(.68+.32*sqrt(max(0.,1.-x*x)))*(.72+.28*(z*.5+.5));
  float ribbon=(.94-.88*ink)*sheen;
  v=mix(v,ribbon,mask);wordAlpha=mix(wordAlpha,ink,mask);
  if(mask>.1){inkCoord=q.y*.42-t*.11+side*.26;inkStrength=1.;}
 }
 return v;
}
float cells(vec2 p,float t){
 // Repeating lens cells refract a complete lyric into each curved surface.
 vec2 q=flow(rotate(.13*sin(t*.45))*p,t,.035)*vec2(2.1,2.1);
 float row=floor(q.y+.5);
 q.x+=mod(row,2.)*.5;
 vec2 id=floor(q+.5),local=fract(q+.5)-.5;
 float r=length(local);
 float breathe=1.+.13*sin(t*1.1+id.x*1.7+id.y*2.3);
 vec2 lens=local*(.87+.80*r*r)/breathe;
 lens=rotate(.12*sin(t+id.y))*lens;
 float d=sd(lens+vec2(.5));
 float v=carved(d,p,t,220.);
 float rim=1.-smoothstep(.008,.016,abs(r-.47));
 float lighting=.64+.36*sqrt(max(0.,1.-r*r/.25));
 v=v*lighting;
 v=mix(v,.97,rim*.85);
 inkCoord=d*14.+id.x*.17+id.y*.23+t*.06;
 inkStrength=.83+.17*rim;
 return v;
}
float infinityLoop(vec2 p,float t){
 // A Cassini surface carries the lyric around two connected throats.
 vec2 q=rotate(PI*.5+.19*sin(t*.4))*p;
 q.y+=.035*sin(q.x*7.-t*.7);
 q*=1.55;
 float focus=.38+.035*sin(t*.7);
 vec2 w=vec2(q.x*q.x-q.y*q.y-focus*focus,2.*q.x*q.y);
 float r=max(.004,length(w));
 float theta=atan(w.y,w.x)/(2.*PI);
 float depth=-log(r)*.84+t*.46;
 vec2 st=vec2(fract(theta*2.+t*.035),fract(depth));
 float d=lineSD(st);
 float v=carved(d*.12,q,t,220.);
 float ridge=pow(.5+.5*cos(depth*2.*PI),30.);
 v=mix(v,.98,ridge*.5);
 inkCoord=theta*.75+depth*.19+d*.7;inkStrength=.92;
 return v*(.4+.6*smoothstep(.005,.13,r));
}
float origami(vec2 p,float t){
 vec2 q=rotate(t*.09)*p;
 float r=length(q),theta=atan(q.y,q.x);
 float n=5.;
 float sector=floor((theta+PI)/(2.*PI/n));
 float a=mod(theta+PI,2.*PI/n)-PI/n;
 float hinge=.68+.28*sin(t*.8+sector*.9);
 vec2 facet=vec2(cos(a),sin(a)/hinge)*r;
 vec2 st=vec2(fract(facet.x*1.45-t*.13),fract(facet.y*9.+.5));
 float d=lineSD(st);
 float v=carved(d*.13,q,t,235.);
 v*=.69+.31*cos(a*n*.7);
 inkCoord=sector*.19+facet.x*.52+t*.06;inkStrength=.9;
 return v;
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
 if(m==10)return helix(p,t);
 if(m==11)return cells(p,t);
 if(m==12)return infinityLoop(p,t);
 if(m==13)return origami(p,t);
 return recursion(p,t);
}
vec3 pigment(float x){
 vec3 violet=vec3(.66,.32,1.);
 vec3 cyan=vec3(.12,.94,1.);
 vec3 lime=vec3(.73,1.,.20);
 float s=mod(x,3.);
 if(s<1.)return mix(violet,cyan,smoothstep(.12,.88,s));
 if(s<2.)return mix(cyan,lime,smoothstep(.12,.88,s-1.));
 return mix(lime,violet,smoothstep(.12,.88,s-2.));
}
vec3 coloredWorld(vec2 p,float t,int m){
 inkCoord=p.x*.6+p.y*.3+t*.05;inkStrength=.84;wordAlpha=0.;
 float v=world(p,t,m);
 v=mix(v,1.-v,negative);
 float selection=smoothstep(.53,.83,.5+.5*sin(inkCoord*2.*PI));
 // Selective ink leaves broad silver, white and black regions intact.
 float amount=selection*inkStrength*(.76+.18*accent);
 vec3 dye=pigment(t*.14+inkCoord*.18);
 vec3 col=mix(vec3(v),vec3(v)*dye,amount);
 float edge=pow(1.-abs(v*2.-1.),4.);
 col+=dye*edge*selection*.025;
 return col;
}
void main(){
 float t=time;
 // Contain the complete original portrait frame in a square, without stretching.
 vec2 sourceuv=(uv-.5)*vec2(16./9.,1.)+.5;
 if(sourceuv.x<0. || sourceuv.x>1.){frag=vec4(0.);return;}
 vec2 p=(sourceuv-.5)*vec2(1.,16./9.);
 p/=1.+.035*hit+.025*accent;
 p=rotate(.009*sin(t*4.))*p;
 vec2 lensCenter=vec2(.22*sin(t*.43),.48*sin(t*.27));
 vec2 lensDelta=p-lensCenter;
 p=lensCenter+lensDelta*(1.-.16*exp(-dot(lensDelta,lensDelta)*19.));
 float phase=fract((t+.33)*99./60.);
 negative=1.-smoothstep(.065,.070,phase);
 if(section>=12&&section<20&&mod(floor((t+.33)*99./60.),4.)>0.)negative=0.;
 vec3 col=coloredWorld(p,t,scene);float alpha=wordAlpha;
 // Forms dissolve through one another at line changes; no caption layer exists.
 if(previous!=scene&&morph<1.){
  float ring=smoothstep(0.,1.,morph);
  vec3 prev=coloredWorld(p*(1.+ring*.28),t,previous);
  float w=smoothstep(-.18,.18,ring*1.6-length(p));
  col=mix(prev,col,w);alpha=mix(wordAlpha,alpha,w);
 }
 col=clamp(col+(hash(uv*resolution+floor(t*12.))-.5)*.009,0.,1.);
 frag=vec4(alpha>0.?col:vec3(0.),clamp(alpha,0.,1.));
}
