#version 330
in vec2 uv;uniform sampler2D scene;uniform vec2 resolution;uniform float time,hit,accent,energy;uniform int chapter;out vec4 frag;
void main(){
vec2 p=uv-.5;float r=length(p);vec2 px=1./resolution;
float split=(.00035+.0012*hit)*smoothstep(.12,.7,r);
vec2 bend=uv+p*r*r*.022;
vec3 c=texture(scene,bend).rgb;c.r=texture(scene,bend+p*split).r;c.b=texture(scene,bend-p*split).b;
vec3 glow=vec3(0.);
for(int i=0;i<8;i++){float a=float(i)*.785398;vec2 d=vec2(cos(a),sin(a));glow+=max(vec3(0.),texture(scene,bend+d*px*5.).rgb-.65);glow+=max(vec3(0.),texture(scene,bend+d*px*13.).rgb-.65)*.5;}
c+=glow*.028;
// Brief local highlight pulses preserve the dark frame structure.
c*=.92+hit*.12+accent*.055;
c*=1.-.24*pow(r*1.35,2.);
if((chapter==4 || chapter==7) && hit>.80){c=mix(c,vec3(1.)-min(c,vec3(1.)),.78);}
c*=1.25;c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);c=pow(c,vec3(.4545));
float grain=fract(sin(dot(gl_FragCoord.xy+time*30.,vec2(12.9898,78.233)))*43758.5453);
c+=(grain-.5)*.008;
frag=vec4(c,1.);
}
