#version 330
uniform float time,bass,mid,high,hit,accent,age,progress,number;
uniform int mode,composition,phrase,section;
uniform vec2 resolution;
uniform sampler2D lyric,striptype,atlas;
in vec2 uv;
out vec4 frag;
const float PI=3.14159265359;
mat2 rot(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float box(vec2 p,vec2 b){vec2 d=abs(p)-b;return length(max(d,0.))+min(max(d.x,d.y),0.);}
float ink(float d,float w){return 1.-smoothstep(w,w+.002,abs(d));}
float maskUV(vec2 q){return step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);}
float letters(vec2 q){return texture(lyric,clamp(q,0.,1.)).r*maskUV(q);}
float words(vec2 q){return texture(striptype,clamp(q,0.,1.)).r*maskUV(q);}
float art(vec2 q,int id){
 // Mirror the optical field, keeping a half-texel guard inside each atlas tile.
 q=1.-abs(mod(q,2.)-1.);
 q=clamp(q,.004,.996);
 vec2 tile=vec2(float(id%3),float(id/3));
 return texture(atlas,(q+tile)/vec2(3.,2.)).r;
}
float ringwords(vec2 p,float radius,float thick,float spin,float repeat){
 float r=length(p);float angle=atan(p.y,p.x)/(2.*PI);
 return words(vec2(fract(angle*repeat+spin),(r-radius)/thick+.5));
}
float wire(vec2 p,float t){
 float r=length(p);float a=atan(p.y,p.x);
 float spiral=sin(a*16.+log(r+.035)*14.-t*2.);
 float rim=pow(.5+.5*cos(r*71.-sin(a*9.+t)*2.),22.);
 return pow(abs(spiral),58.)*.4+rim*.35;
}
float chrome(vec2 p,float t){
 vec2 q=p*4.;
 for(int i=0;i<3;i++)q+=vec2(sin(q.y*1.6+t*.55),cos(q.x*1.7-t*.67))*.31;
 float surface=sin(q.x*2.+q.y*3.)+cos(q.y*3.-q.x*1.2);
 return pow(.5+.5*sin(surface*4.+t*.7),9.);
}
float lattice(vec2 p,float t){
 vec2 q=rot(.14*sin(t*.4))*p;
 float r=max(abs(q.x),abs(q.y)*.75)+.008;
 float z=-log(r)*3.+t*1.8;
 float a=atan(q.y,q.x);
 return ink(sin(z*3.),.035)*.6+ink(sin(a*8.),.025)*.4;
}
float eye(vec2 p,float t){
 vec2 q=p-vec2(0.,-.16);
 q.x+=.025*sin(q.y*11.+t);q=rot(.13*sin(t*.8))*q;
 q*=1.+.06*sin(t*2.1);
 float r=length(q);
 float iris=art(q*vec2(.91,.59)/(1.+hit*.12)+.5,0);
 // The real pupil opens onto a rotating typographic throat.
 vec2 z=rot(t*.28+log(r+.01)*.21)*q;
 float a=atan(z.y,z.x);
 float tunnel=art(vec2(a/(2.*PI)+.5,fract(-log(r+.004)*.35+t*.17)),1);
 float pupil=1.-smoothstep(.105,.17,r);
 iris=mix(iris,tunnel*.8,pupil);
 iris=max(iris,ringwords(q,.26+.014*sin(t),.045,-t*.04,3.)*.95);
 return iris;
}
float cathedral(vec2 p,float t){
 vec2 q=p-vec2(.035*sin(t*.43),-.17);
 float r=max(abs(q.x),abs(q.y)*.72)+.01;
 float z=-log(r)*.48+t*.18;
 float angle=atan(q.y,q.x);
 float wall=art(vec2(angle/PI+sin(z)*.06,fract(z)),1);
 float cells=step(.5,fract(z*8.))*step(.5,fract(angle/PI*8.));
 wall*=.65+.35*smoothstep(.02,.45,r);
 wall=max(wall,lattice(q,t)*.65);
 // Words engraved on the infinite four walls.
 vec2 tu=vec2(fract(angle/PI*2.),fract(z*3.));
 float type=words(tu)*smoothstep(.1,.6,r);
 return mix(wall,1.-wall,type*.8)+cells*.045;
}
float flower(vec2 p,float t){
 vec2 q=p-vec2(0.,-.22);float r=length(q);float a=atan(q.y,q.x);
 float sides=6.+float(section%3)*2.;
 float fold=abs(mod(a+t*.12,2.*PI/sides)-PI/sides);
 vec2 z=vec2(cos(fold),sin(fold))*r;
 float bg=art(z*vec2(1.65,2.)+vec2(.18,.23)+.025*sin(t*.8),2);
 float original=art(rot(-t*.14)*q*1.2+.5,2);
 bg=mix(bg,original,1.-smoothstep(.22,.46,r));
 float spokes=pow(.5+.5*sin(a*21.+r*29.-t*2.),28.)*smoothstep(.25,.45,r);
 return max(bg,spokes*.65);
}
float maskface(vec2 p,float t){
 vec2 q=p-vec2(0.,-.15);
 q.x*=1.+.13*sin(q.y*8.-t*.8);
 q.y+=.035*sin(q.x*11.+t*.7);
 q.y-=smoothstep(.04,.35,q.y)*(.065*sin(t*2.8)+.08*accent);
 float bg=art(q*vec2(1.04,.68)/(1.+.09*hit)+.5,3);
 float mouth=1.-smoothstep(.14,.2,length((q-vec2(0.,.20))*vec2(1.7,.75)));
 float r=length(q-vec2(0.,.20));float an=atan(q.y-.2,q.x);
 float abyss=art(vec2(an/PI+t*.07,-log(r+.01)*.25-t*.2),0)*.65;
 bg=mix(bg,abyss,mouth*.75);
 return bg;
}
float handworld(vec2 p,float t){
 vec2 q=rot(.08*sin(t*.6))*(p-vec2(0.,-.12));
 float artv=art(q*vec2(1.06,.65)+.5+vec2(.012*sin(t),.02*cos(t*.7)),4);
 vec2 orb=p-vec2(.035*sin(t*.8),-.34);
 orb=rot(t*.42)*orb;orb.y*=1.6;
 float rings=ink(length(orb)-.26,.0025)*.9+ink(length(orb)-.31,.001)*.5;
 return max(artv,rings);
}
float xerox(vec2 p,float t){
 vec2 q=p-vec2(0.,-.1);
 float r=length(q);float a=atan(q.y,q.x);
 q=rot(.2*sin(t*.7)+.13*sin(r*7.-t))*q;
 q+=.035*vec2(sin(q.y*11.+t),sin(q.x*9.-t));
 float v=art(q*vec2(1.2,.7)+.5,5);
 float shards=pow(.5+.5*sin(a*11.+r*40.-t),28.);
 return max(v,shards*.45);
}
float tunneltype(vec2 p,float t){
 vec2 q=rot(t*.13)*p;float r=length(q);float a=atan(q.y,q.x);
 float depth=-log(r+.009)*1.1+t*.7;
 vec2 tx=vec2(fract(a/PI*2.+.15*sin(depth)),fract(depth));
 float v=words(tx)*(.3+.7*smoothstep(.01,.7,r));
 float substrate=art(vec2(a/PI,depth*.32),2)*.5;
 return max(v,substrate);
}
float storyboard(vec2 p,float t){
 if(mode==0)return eye(p,t);
 if(mode==1)return handworld(p,t)*.83+chrome(p,t)*.13;
 if(mode==2)return cathedral(p,t);
 if(mode==3)return tunneltype(p-vec2(0.,-.16),t);
 if(mode==4)return flower(p,t);
 if(mode==5)return maskface(p,t);
 if(mode==6)return xerox(p,t);
 if(mode==7){
  vec2 q=p;float a=atan(q.y+.18,q.x);float r=length(q+vec2(0.,.18));
  float folds=abs(mod(a+t*.17,PI/2.)-PI/4.);
  q=vec2(cos(folds),sin(folds))*r;
  return art(q*vec2(1.5,1.3)+vec2(.18,.23),3);
 }
 if(mode==8){
  vec2 q=p;float r=length(q);float an=atan(q.y,q.x);
  q=rot(sin(r*8.-t)*.45+t*.18)*q;
  float v=art(q*vec2(1.35,.8)+.5,5);
  return mix(v,chrome(q,t),.28)+ringwords(p,.41,.08,-t*.12,3.)*.45;
 }
 if(mode==9){
  float r=length(p);float a=atan(p.y,p.x);
  vec2 q=vec2(a/PI*2.,-log(r+.008)*.4-t*.22);
  return art(q,0)*.62+tunneltype(p,t)*.38;
 }
 if(mode==10){
  vec2 q=p;float slit=sin(q.y*20.+t*.5);
  q.x+=.045*step(0.,slit)*sin(t*.85);
  float v=maskface(q,t);
  return mix(v,1.-v,step(.97,sin(p.y*34.+t*.3))*.45);
 }
 if(mode==11){
  vec2 q=p-vec2(0.,-.15);q=rot(.14*sin(t*.6))*q;
  float v=art(q*vec2(.98,.64)+.5,1);
  // Small voids carry worlds inside worlds.
  for(int i=0;i<3;i++){
   float fi=float(i);vec2 orb=q-vec2(.25*sin(t*.53+fi*2.1),.44*cos(t*.43+fi*2.1));
   float m=1.-smoothstep(.1,.105,length(orb));
   v=mix(v,art(orb*4.+.5,i==0?0:3),m);
  }
  return v;
 }
 if(mode==12){
  vec2 q=p;float band=floor((q.y+.9)*6.);
  q.x+=sin(t*.5+band)*.08;
  float v=art(q*vec2(1.1,.65)+.5,5);
  return mix(v,1.-v,step(.5,fract(band*.5))*.15);
 }
 // ALONE: a single figure in a deep black iris, orbiting fragments of itself.
 vec2 q=p-vec2(0.,-.22);float r=length(q);
 float figure=art(q*vec2(1.5,.9)+.5,3);
 float rim=ink(r-.41,.0018)+ink(r-.43,.0008)*.5;
 return figure*(1.-smoothstep(.28,.57,r))+rim*.65+wire(q,t)*smoothstep(.35,.7,r)*.25;
}
void main(){
 float t=time;float intro=exp(-age*11.);
 vec2 p=(uv-.5)*vec2(1.,16./9.);
 vec2 cam=rot(.008*sin(t*4.)+.018*accent*sin(t*29.))*p;
 cam/=(1.+.045*hit+.045*accent);
 cam.x+=.003*hit*sin(t*73.);
 // Frame tears are localized to phrase entrances, with a stable image between them.
 float tear=step(.84,hash(vec2(floor(uv.y*13.),number)))*intro;
 cam.x+=tear*.07*sin(number*7.);
 // An optical zoom through the cut bridges each lyric-world transition.
 float aperture=intro*.055;
 cam*=1.+aperture*sin(number*1.7);
 float v=storyboard(cam,t);
 float r=length(cam);
 // Refractive rings and cut-out glass shards create parallax above the background.
 vec2 op=cam-vec2(.23*sin(t*.42),.49*cos(t*.35));
 float glass=ink(length(op*vec2(1.,1.4))-.14,.0013);
 v=max(v,glass*.85);
 float an=atan(cam.y,cam.x);
 float motes=pow(max(0.,sin(an*17.+r*33.-t*2.)),80.)*pow(max(0.,sin(r*62.+t*4.)),16.);
 v=max(v,motes*.6*smoothstep(.25,.8,r));
 // A tight set of authored typography compositions, not a fixed subtitle block.
 vec2 q=p;vec2 scale=vec2(.93,.75);
 if(composition==0){q-=vec2(0.,.46);q=rot(-.035+.02*sin(t))*q;}
 if(composition==1){q-=vec2(0.,.34);q.x*=1.+q.y*.23;scale=vec2(.91,.92);}
 if(composition==2){q-=vec2(.025*sin(t),.30);q=rot(.10*sin(t*.5))*q;q.y+=.04*sin(q.x*5.+t*.6);scale=vec2(.91,.78);}
 if(composition==3){q-=vec2(0.,.43);q.x+=q.y*.13;scale=vec2(.92,.75);}
 if(composition==4){q-=vec2(0.,.48);q=rot(.04*sin(t))*q;scale=vec2(.94,.7);}
 if(composition==5){q-=vec2(0.,-.40);q=rot(-.045)*q;scale=vec2(.91,.72);}
 if(composition==6){q-=vec2(0.,.04);scale=vec2(.94,1.13);q.x*=1.+.11*sin(q.y*4.+t);}
 if(composition==7){q-=vec2(0.,.40);scale=vec2(.92,.87);q.y+=.018*sin(q.x*13.-t);}
 q/=1.+.05*accent+intro*.15;
 q.x+=intro*.055*sign(sin(q.y*21.+number));
 vec2 tu=q/scale+.5;
 float glyph=letters(tu);
 vec2 px=vec2(.004,.0054);
 float edge=max(max(letters(tu+vec2(px.x,0)),letters(tu-vec2(px.x,0))),max(letters(tu+vec2(0,px.y)),letters(tu-vec2(0,px.y))));
 // Long shadows leave echoes which travel back into the architecture.
 float echo=0.;
 for(int i=1;i<=3;i++){
  vec2 e=(tu-.5)*(1.+float(i)*.10)+.5+vec2(float(i)*.008,-float(i)*.024);
  echo=max(echo,letters(e)*(.24-float(i)*.045));
 }
 v=mix(v,1.-v,echo*(1.-edge));
 v=mix(v,.008,edge*.98);
 // A silver highlight sweeps across the embossed type on accented words.
 float metal=.84+.16*sin(tu.y*18.-t*1.3);
 v=mix(v,metal,glyph);
 // Satellites of the active lyric orbit the main object. All are the real lyric.
 if(composition==0||composition==4||composition==5){
  vec2 rp=p-vec2(0.,-.22);
  float ring=ringwords(rp,.38,.041,t*.025,3.);
  v=mix(v,.95,ring*(1.-edge)*.8);
 }
 if(composition==1||composition==3||composition==7){
  vec2 ribbon=p;float yy=.74+.018*sin(p.x*9.+t);
  float s=words(vec2(fract((ribbon.x+.5)*1.7-t*.18),(ribbon.y+yy)/.085+.5));
  v=mix(v,.94,s*(1.-edge)*.7);
 }
 // Beat-synced negative photography. Lyric accents also invert cut-out strips.
 float phase=fract((t+.33)*99./60.);
 float negative=(1.-smoothstep(.066,.070,phase))*.98;
 if(section>=12&&section<20&&mod(floor((t+.33)*99./60.),4.)>0.)negative=0.;
 v=mix(v,1.-v,negative);
 float slit=step(.93,sin(uv.y*20.+number))*accent*.32;
 v=mix(v,1.-v,slit);
 v*=1.-.18*smoothstep(.50,1.,r);
 v+=(hash(uv*resolution+floor(t*12.))-.5)*.014;
 v=clamp(v,0.,1.);
 frag=vec4(v,v,v,1.);
}
