#version 330
in vec3 world;in vec3 norm;in vec3 local;in vec4 mat;
uniform int istext;uniform vec3 eye;uniform float time,bass,high,hit;uniform int chapter;
out vec4 frag;
float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
void main(){
vec3 N=normalize(norm),V=normalize(eye-world);if(!gl_FrontFacing)N=-N;
vec3 R=reflect(-V,N);vec3 L=normalize(vec3(-3,5,7)-world),L2=normalize(vec3(5,-1,3)-world);
float fres=pow(1.-max(dot(N,V),0.),3.);float dif=max(0.,dot(N,L));
vec3 purple=vec3(.54,.15,1.0),cyan=vec3(.02,.8,.85),acid=vec3(.42,1.0,.015);
vec3 color=mix(purple,cyan,.5+.5*sin(mat.w*4.1+time*.22));if(mod(mat.w*13.,5.)<1.)color=acid;
float env1=pow(.5+.5*sin(R.y*10.+R.z*4.0),14.);
float env2=pow(.5+.5*cos(R.x*8.-R.z*2.),30.);
float env3=pow(max(0.,dot(R,normalize(vec3(-2,3,3)))),30.);
float spec=pow(max(dot(N,normalize(L+V)),0.),75.)*1.4;
float groove=pow(.5+.5*cos(local.x*90.+local.y*40.),25.);
float fine=pow(.5+.5*sin(local.y*140.+local.z*22.),60.);
vec3 chrome=vec3(.035+.15*dif+.70*env1+.40*env2+spec+.55*env3);
chrome+=color*(.10*max(dot(N,L2),0.)+.25*fres);
chrome*=.88+.12*groove;
vec3 white=vec3(.15+.65*dif)+color*.13*max(dot(N,L2),0.)+vec3(spec*.5);
vec3 neon=color*(.40+1.2*dif)+color*fres*1.3+vec3(spec*.6);
vec3 black=vec3(.012+.03*dif)+color*fres*.35+vec3(spec*.8+env1*.1);
vec3 col=chrome;
if(mat.x>.5 && mat.x<1.5)col=white;
if(mat.x>1.5 && mat.x<2.5)col=neon;
if(mat.x>2.5 && mat.x<3.5)col=black;
if(mat.x>3.5)col=color*(1.+high*.8);
if(mat.z>.5){
 float checker=step(0.,sin(atan(local.y,local.x)*24.+time*.7)*sin(local.z*38.+time*.3));
 col=mix(vec3(.012),vec3(.9),checker)*(.35+.65*dif)+color*fres*.32+vec3(spec*.3);
}
if(istext==1 && mat.x>.5 && mat.x<1.5){
 float veins=pow(.5+.5*sin(local.x*23.+sin(local.y*17.+time*1.8)*2.7+sin(local.x*41.-local.y*13.)*.6),25.);
 float chips=pow(.5+.5*sin(local.x*51.+local.y*71.),40.);
 col*=1.-veins*.18-chips*.035;
 col+=color*pow(.5+.5*sin(local.y*16.+time*3.),50.)*.065;
}
// Fine moving etched bands are part of the physical material.
col+=color*fine*.07*(.35+high);
float dist=length(eye-world);float fog=exp(-max(0.,dist-7.)*.055);
col=mix(vec3(.002,.003,.007),col,fog);
col*=mat.y;
frag=vec4(col,1.);
}
