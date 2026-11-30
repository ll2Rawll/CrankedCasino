#version 330
in vec3 position;in vec3 normal;in vec3 center;in vec3 meta;
in vec4 m0;in vec4 m1;in vec4 m2;in vec4 m3;in vec4 material;
uniform mat4 vp;uniform float time,progress,focus,bass,mid,high,hit,accent;uniform int istext,chapter;
out vec3 world;out vec3 norm;out vec3 local;out vec4 mat;
mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}
mat3 rotZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
void main(){
vec3 p=position,n=normal;
if(istext==1){
 float i=meta.x+meta.y*13.;
 float arrive=1.-smoothstep(0.,.19,progress),leave=smoothstep(.80,1.,progress);
 float deform=(arrive*.8+leave*.75+.35*pow(sin(time*3.1),2.))*(1.-.82*focus);
 float action=sin(i*1.91+time*.9);
 mat3 r=rotY(deform*action*1.15)*rotX(deform*sin(i*2.9)*.95);
 p=r*(p-center)+center;n=r*n;
 p.z+=deform*(sin(i*1.2)*.55+.5)+.11*sin(center.x*2.+time*2.5);
 // The letter bodies bend through space while preserving their connected faces.
 float bend=(chapter==4 || chapter==7) ? .26 : .08;
 p.z+=bend*sin(position.x*1.7+time*2.4)-position.x*position.x*.045;
 if(chapter==0){mat3 jaw=rotX(sign(center.y)*(.10+.11*sin(time*2.)));p=jaw*p;n=jaw*n;}
 if(chapter==1){p.z+=.18*sin(center.x*1.5-time*3.);}
 if(chapter==2){mat3 bloom=rotY(.10*sin(center.x+time));p=bloom*p;n=bloom*n;}
 if(chapter==5 || chapter==6){mat3 fold=rotX(leave*.65);p=fold*p;n=fold*n;}
 p.y+=arrive*sin(i*4.)*.26+leave*sin(i*3.+time)*.28;
 float curve=((chapter==4 || chapter==7) ? .18+.42*(1.-focus) : .08+.14*(1.-focus));
 float theta=p.x*curve;float ox=p.x;
 p.x=sin(theta)/curve;p.z+=(cos(theta)-1.)/curve;
 n=rotY(-theta)*n;
 if(chapter==2){p.y+=sin(ox*1.4+time*2.)*.18*(1.-focus);}
 if(chapter==0){p.y+=leave*sign(center.y)*.42;p.z+=leave*abs(center.x)*.2;}
 if(chapter==2 || chapter==4){p.z+=leave*.5*sin(center.x*1.8+time*4.);}
 if(chapter==7){p+=leave*vec3(sin(i*9.),cos(i*13.),sin(i*4.))*.8;}
}
mat4 model=mat4(m0,m1,m2,m3);vec4 v=model*vec4(p,1.);if(istext==0 && chapter!=5 && chapter!=6){v.x+=.12*sin(v.y*1.8+time*1.4)*cos(v.z*.5);v.y+=.08*cos(v.x*2.+time*1.8);}
world=v.xyz;vec3 sc2=vec3(dot(m0.xyz,m0.xyz),dot(m1.xyz,m1.xyz),dot(m2.xyz,m2.xyz));norm=normalize(mat3(model)*(n/max(sc2,vec3(.00000001))));local=position;mat=material;gl_Position=vp*v;
}
