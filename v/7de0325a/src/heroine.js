// Три клиентки. Метр, +Z вперёд. Движения заданы в координатах фигуры и не требуют внешних клипов.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TAU, clamp, smooth, damp, log } from './util.js';
import { hasSleeve, sleeveSpan, shoulderOf, neckHeight } from './garment-form.js';

const CFG = {
  duration: { idle:0, idle2:0, walk:0, look:1.9, happy:1.7, wow:1.6, curtsy:2, pose1:0, pose2:0, pose3:0, arms:0, wave:0 },
  waveRate: Math.PI*112/60, // два удара подиума на полный взмах
  walk:1.16, stride:1.16, // м/с и расстояние за два шага в reveal
  pivotPitch:.258, pivotYaw:.045, // полупальцы при вращении
  shrink: .008, // запас под тканью, м
  underEdge:.012, // отступ маски от выреза в garment.cover
  sideRise:.85, // высота бокового столбца закрытого лифа в долях высоты до шеи
  lowSleeve:.8, // на бюстье спуск 0,6…1 неразличим по вырезу. Середина, как в «Лунном бале»
};
const KEYS = { hips:'Hips', spine:'Spine', spine1:'Spine1', chest:'Spine2', neck:'Neck', head:'Head' };
for (const s of ['L','R']) for (const [k,v] of Object.entries({ shoulder:'Shoulder', arm:'Arm', fore:'ForeArm', hand:'Hand', thigh:'UpLeg', shin:'Leg', foot:'Foot', toe:'ToeBase' })) KEYS[k+s]=(s==='L'?'Left':'Right')+v;
const V = THREE.Vector3;
async function model(id) {
  if(!['iris','yuna','amara','dummy'].includes(id))throw Error('Неизвестная клиентка '+id);
  const base=new URL('../../../a/e8a95f0a/heroines/'+id+'/',import.meta.url);
  const [{scene:group},fit]=await Promise.all([new GLTFLoader().loadAsync(base+'model.glb'),fetch(base+'fit.json').then(r=>r.json())]);
  let mesh;group.traverse(o=>{if(o.isSkinnedMesh&&!mesh)mesh=o;});
  const bones={};
  for(const k in KEYS)bones[k]=mesh.skeleton.bones.find(o=>o.name.replace(/^mixamorig:?/,'')===KEYS[k]);
  return {group,mesh,fit,bones};
}

// Материал. Общая программа для трёх клиенток, одна текстура и один вызов на фигуру.
// Зоны GLB: тело 0, голова 1, пряди 2, глаз 3, зубы 4, рот 5, мост шеи 6, ресницы 7.
const SURFACE_VS = `
attribute vec3 aCut;
uniform float edgeY[64];
uniform vec4 dress;
float underCloth(){
  if(dress.x < .5 || aCut.y > 1.1) return 0.;
  float c = aCut.x;
  int i = int(c)%64;
  float top = mix(edgeY[i],edgeY[(i+1)%64],fract(c));
  // В боковом шве ворот подогнут. Под мышкой кожа на руке поднимается,
  // а нижняя часть складки должна оставаться внутри лифа.
  float x=abs(position.x);
  float pit=smoothstep(.058,.107,x)*(1.-smoothstep(.128,.155,x))
    *smoothstep(1.195,1.255,top)*(1.-smoothstep(1.327,1.39,top))
    *(1.-smoothstep(.62,.95,aCut.z));
  float torso = smoothstep(-.006,.010,top-position.y+.016*pit)*smoothstep(-.004,.012,position.y-dress.y);
  float sleeve = smoothstep(-.012,.025,dress.z-aCut.y)*smoothstep(-.012,.025,aCut.y-dress.w);
  return mix(torso,sleeve,aCut.z*(1.-pit));
}
`;
const SURFACE_FS = `
varying vec4 vRest, vDetail; varying float vArm;
varying vec3 vComb;
varying vec3 vForward;
uniform vec3 faceFrame, skinTint, irisTint, lips;
uniform vec4 dress;
uniform vec3 bodyAlbedo;
uniform vec4 shoulderForm, armJoints, lining;
uniform vec4 eyeShape, bodyShape;
uniform vec2 pieces;
uniform float ankleX;
uniform vec2 gaze;
uniform vec3 makeup;
uniform float lid;
uniform float expression, mouthOpen;
float sq(float f){return f*f;}
float oval(vec2 st,vec2 origin,vec2 size){vec2 d=(st-origin)/size;return exp(-dot(d,d));}
float grain(vec2 a){
  vec3 p=fract(vec3(a.xyx)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
// Веснушки в координатах головы: не плывут за камерой. На дальнем плане пятнышки затухают.
float speckles(vec2 p,float width){
  vec2 c=floor(p), d=fract(p)-.5;
  float rnd=grain(c);
  d+=.62*vec2(grain(c+.8)-.5,grain(c+.4)-.5);
  float r=.035+.116*rnd;
  return (1.-smoothstep(r*.4,r+width+.018,length(d)))*rnd*(1.-smoothstep(.19,.62,width));
}
// Рисунок радужки, тёмный лимб и зрачок. Затенение верхним веком остаётся на месте.
vec3 cornea(vec3 p,vec3 N,vec3 V,vec3 L,vec3 key){
  float side=sign(p.x);
  vec2 st=(p.xy-vec2(side*eyeShape.x,eyeShape.y))/eyeShape.w;
  vec2 q=st-gaze;
  float r=length(q), a=atan(q.y,q.x), fw=clamp(fwidth(r),.014,.32);
  float rays=.095*sin(a*37.+sin(29.*a-r*4.))+.065*sin(a*61.+sin(a*25.)+r*3.);
  vec3 col=irisTint*(1.14-.77*q.y+rays);
  col+=vec3(.119,.067,.012)*exp(-sq((r-.62)/.18))*(.77+3.*rays);
  col=mix(col,vec3(.014,.007,.012),.92*smoothstep(.71,.97,r));
  col=mix(vec3(.005,.002,.006),col,smoothstep(.43-fw,.485+fw,r));
  vec3 sclera=mix(vec3(.82,.75,.70),vec3(.41,.21,.17),smoothstep(.85,2.,abs(st.x)));
  col=mix(col,sclera,smoothstep(.94-fw,1.+fw,r));
  float occl=mix(.91,.25,smoothstep(-.42,.84,st.y+lid*1.35));
  vec3 eye=col*occl*(.72+max(0.,dot(N,L))*.29)*mix(vec3(1.),key,.15);
  // Два отражения окна на выпуклой роговице, отдельно от вращения радужки.
  vec3 H=normalize(V+L);
  vec2 refr=st+1.18*(vForward.xy-V.xy)-.14*gaze;
  float soft=pow(max(0.,dot(N,H)),58.);
  float light=1.-smoothstep(.11,.15+fw*.55,length(refr-.52*L.xy));
  float second=1.-smoothstep(.04,.087+fw*.33,length(refr-vec2(.42,.12)));
  float window=oval(refr,vec2(-.34,.26),vec2(.25,.36));
  return eye+vec3(.87,.95,1.)*(.05*soft+.92*light+.53*second+.09*window)*(1.-lid);
}
vec3 character(vec3 tex,vec3 N,vec3 V,float shadow){
  vec3 P=vRest.xyz, p=(P-vec3(0.,faceFrame.x,faceFrame.z))/faceFrame.y;
  vec2 a=vec2(abs(p.x),p.y);
  float zone=vRest.w;
  bool head=zone>.5&&zone<1.5;
  bool lock=zone>1.5&&zone<2.5;
  bool eye=zone>2.5&&zone<3.5;
  bool body=zone<.5;
  vec3 L=normalize(vec3(-.6,.59,.56)), K=vec3(1.,.86,.75);
  vec3 F=normalize(vec3(.7,.19,.4)), C=vec3(.7,.8,1.);
  vec3 R=normalize(vec3(.54,.52,-.65)), B=vec3(1.,.76,.53);
  #if NUM_DIR_LIGHTS > 0
    L=directionalLights[0].direction;
    K=directionalLights[0].color;
    K=mix(K/max(.45,max(max(K.r,K.g),K.b)),vec3(1.),.40);
  #endif
  #if NUM_DIR_LIGHTS > 1
    F=directionalLights[1].direction;
    C=directionalLights[1].color;
    C=C/max(.36,max(max(C.r,C.g),C.b));
  #endif
  #if NUM_DIR_LIGHTS > 2
    R=directionalLights[2].direction;
    B=directionalLights[2].color;
    B=B/max(1.,max(max(B.r,B.g),B.b));
  #endif
  float nv=max(0.,dot(N,V)),nl=dot(L,N),nf=max(0.,dot(N,F)),nr=max(0.,dot(N,R));
  float visible=mix(.4,1.,shadow);
  vec3 H=normalize(V+L);
  float shine=max(dot(H,N),0.);
  float edge=sq(1.-nv);
  if(eye)return cornea(p,N,V,L,K);
  if(zone>6.5)return vec3(.024,.008,.006)*(.52+.28*nl+.35*nr);
  if(zone>3.5 && zone<4.5) {
    float q=abs(p.x)/lips.y;
    float seam=pow(max(0.,cos(q*25.13)),23.)*.065;
    return mix(vec3(.077,.009,.011),vec3(.94,.82,.71)*(.66+.12*nl-.53*q*q-seam)*(1.-smoothstep(.002,.019,p.y-lips.x)*.48),smoothstep(.087,.38,mouthOpen));
  }
  if(zone>4.5 && zone<5.5)return vec3(.061,.007,.012)+vec3(.106,.02,.025)*oval(p.xy,vec2(0.,lips.x-.02),vec2(.064,.013));
  // Независимое освещение волос. Продольный блик и сдвинутый широкий отблеск.
  float hair=lock?1.:0.;
  if(head){
    float hairline=1.-smoothstep(.56,.82,tex.r/skinTint.r);
    float hairZone=max(smoothstep(.655,.73,p.y),max(smoothstep(.18,.235,a.x),1.-smoothstep(-.09,.06,p.z)));
    hair=max(hair,hairline*hairZone);
  }
  vec3 fiber=vec3(0.);
  if(hair>.001){
    vec3 T=normalize(vComb-N*dot(vComb,N)+.001);
    float h=dot(T,H);
    float spec=exp(-sq((h-.15)*8.))*.069+exp(-sq((h+.22)*5.))*.036;
    float gloss=smoothstep(.01,.25,tex.r);
    fiber=tex*(.39+K*(.65*max(nl,0.)+.12)*visible+C*.21*nf+B*.62*nr)
      +K*spec*(.36+.64*gloss)*smoothstep(-.25,.62,nl)*visible
      +B*edge*nr*(.09+.085*gloss);
    fiber*=1.-.33*vDetail.x;
    if(hair>.999)return fiber;
  }
  // Одинаковый тон в месте соединения шеи, плавный возврат к исходным картам.
  float dist=abs(P.y-(faceFrame.x+faceFrame.y*.127));
  if((head||body||zone>5.5)&&abs(P.x)<.086&&abs(P.z)<.074){
    float band=1.-smoothstep(.011,.041,dist);
    tex=mix(tex,skinTint,band);
  }
  float uniformCloth=0.,shoe=0.,nail=0.,shoulder=0.,bone=0.,softHem=0.,warmLining=0.;
  if(body){
    float x=abs(P.x),y=P.y,z=P.z;
    float front=smoothstep(.005,.048,z);
    // Приводим только базу разных съёмок к тону лица, оставляя розоватые
    // участки кожи. Светлую ткань у выреза не переносим в открытое декольте.
    vec3 base=tex/bodyAlbedo;
    float chroma=base.b-base.r;
    float keep=(1.-smoothstep(.21,.48,chroma))*(1.-smoothstep(.17,.55,abs(base.r-1.)));
    float reach=smoothstep(.15,.202,x)*smoothstep(.817,.93,y);
    float bareY=shoulderForm.y-.053*(1.-front);
    keep*=max(reach,max(1.-smoothstep(shoulderForm.z-.052,shoulderForm.z-.019,y),smoothstep(.005,.031,y-bareY)));
    float hand=smoothstep(.298,.352,x)*(1.-smoothstep(.956,1.038,y));
    keep*=1.-.976*hand;
    vec2 xy=vec2(x,y);
    float neck=smoothstep(.014,.049,dist);
    float elbow=oval(xy,armJoints.xy,vec2(.055,.058));
    float wrist=oval(xy,armJoints.zw,vec2(.043,.046));
    float knuckle=oval(xy,armJoints.zw+vec2(.045,-.07),vec2(.079,.045));
    float knee=oval(xy,vec2(.083,.535),vec2(.076,.056));
    float joint=min(1.,.87*elbow+.72*knee+.4*wrist+.86*knuckle);
    shoulder=oval(xy,bodyShape.xy+vec2(.017,.014),vec2(.073,.064));
    tex=skinTint*mix(vec3(1.),clamp(base,vec3(.69),vec3(1.22)),keep*.78*neck);
    float exposed=max(reach,1.-smoothstep(.76,1.35,y));
    vec3 balance=mix(vec3(1.026,1.123,1.16),vec3(1.024,1.115,1.198),bodyShape.w);
    tex*=mix(vec3(1.),balance,neck*(.44+.56*exposed));
    tex*=mix(vec3(1.),vec3(.955,.859,.889),joint);
    tex*=1.-hand*vec3(.018,.064,.043);
    float dy=y-shoulderForm.x;
    if(dy>-.13 && dy<.089 && x<.208){
      float u=x/.147;
      float arch=.022*u-.006*sin(5.2*u)+.003;
      float span=smoothstep(.004,.023,x)*(1.-smoothstep(.105,.156,x));
      float line=dy-arch;
      float notch=oval(vec2(x,dy),vec2(0.,.009),vec2(.015,.014));
      float rim=exp(-sq(line/.009))*span;
      float hollow=exp(-sq((line-.014)/.016))*span;
      float tendons=exp(-sq((x-.013-.38*dy)/.009))*smoothstep(-.008,.024,dy);
      float redness=notch+.61*hollow+.26*exp(-sq((line+.011)/.01))*span;
      bone=(rim+.56*tendons)*front;
      tex*=1.+bone*.106*neck-redness*vec3(.143,.208,.228)*front*neck;
      float spine=exp(-sq(x/.015)-sq((dy+.013)/.073));
      tex*=1.-(1.-front)*spine*neck*.084;
      vec2 st=mat2(.782,.623,-.623,.782)*vec2(x-.64*P.z+sign(P.x)*.24,P.y+P.z*.245);
      float w=max(fwidth(st.x),fwidth(st.y))*163.;
      float freckles=speckles(st*163.,w)*smoothstep(.32,.68,grain(floor(st*163.)+.313))
        +.54*speckles(st*226.+.728,w*1.35);
      tex*=1.-makeup.x*freckles*neck*(shoulder+.17)*vec3(.106,.182,.147);
    }
    float neckY=shoulderForm.y-.046*(1.-front)-.009*smoothstep(.079,.147,x)
      -bodyShape.w*(.002+.025*smoothstep(.096,.174,x)+.028*vArm);
    float shortY=shoulderForm.w+.005*cos(x*36.);
    float armX=mix(.224,.187,smoothstep(1.02,1.22,y));
    float sd=min(min(neckY-y,armX-x),.036*(.71-vArm));
    float width=clamp(fwidth(sd),.00042,.005);
    // У цветной подкладки нет канта, низ мягко уходит в полутон кожи.
    float low=y-shortY;
    float lined=max(lining.w,pieces.y);
    float hemWidth=max(width,.049*lined);
    float liningMask=smoothstep(-width,width,sd)*smoothstep(-hemWidth,hemWidth,low);
    softHem=lined*(1.-smoothstep(.021,.078,abs(low)))*(1.-vArm);
    sd=min(sd,low);
    float openNeck=pieces.x*smoothstep(1.15,1.183,y);
    float hideHem=pieces.y*smoothstep(.63,.69,dress.y)*(1.-smoothstep(.775,.826,y));
    uniformCloth=liningMask*(1.-max(openNeck,hideHem));
    float cuff=1.-smoothstep(.005,.0065,sd);
    float seam=1.-smoothstep(.00045,.0011+width,abs(sd-.0063));
    float knit=.992+.016*cos(x*3310.)*(1.-smoothstep(.001,.002,fwidth(x)));
    vec3 ivory=vec3(.883,.754,.599);
    // Ткань и фазу волны выбирает garment. У основы без красителя —
    // тёплая айвори, а для шифона берём заданный тон без сдвига оттенка.
    warmLining=pieces.y*(1.-smoothstep(1.02,1.12,y))*(1.-lining.w);
    vec3 linen=mix(ivory*(knit+(1.-lined)*(.052*cuff-.171*seam)),lining.rgb,lining.w);
    tex=mix(tex,linen,uniformCloth);
    if(y<1.01 && x>.23){
      vec2 uv=(vDetail.yz-.5)*8.;
      float r=length(uv*vec2(1.+.095*uv.y,1.));
      float px=clamp(fwidth(r),.03,1.);
      nail=(1.-smoothstep(1.-px,1.+px,r))*smoothstep(.26,.64,vDetail.w);
      vec3 shell=mix(tex,vec3(.83,.361,.305),mix(.5,.31,bodyShape.w));
      shell+=vec3(.146,.125,.11)*smoothstep(.58,.78,uv.y+.2*sq(uv.x));
      tex=mix(tex,shell,nail);
    }
    // Вырез в туфельке между мысом и задником, узкая окантовка.
    if(y<.162){
      float zFoot=(z+.017)/bodyShape.z;
      float shoeY=.045+.052*(1.-smoothstep(-.30,.287,zFoot))+.018*smoothstep(.51,.845,zFoot);
      shoeY+=.016*smoothstep(.021,.041,abs(x-ankleX));
      shoe=smoothstep(-.002,.002,shoeY-y);
      vec3 leather=skinTint*vec3(.70,.775,.82)+vec3(.016,.008,.006);
      float welt=1.-smoothstep(.0008,.0022,abs(shoeY-y-.0024));
      leather=mix(leather,vec3(.86,.504,.253),welt*.72);
      leather*=.27+.73*smoothstep(.0025,.0055,y);
      tex=mix(tex,leather,shoe);
    }
  }
  float lip=0.,cheek=0.;
  if(head && p.z>.16){
    cheek=oval(a,vec2(eyeShape.x+.04,eyeShape.y-.09),vec2(.072,.055));
    lip=oval(a,vec2(.0,lips.x),vec2(lips.y*1.22,.046))*smoothstep(.64,.84,1.-tex.g/max(tex.r,.001));
    float spot=oval(a,vec2(eyeShape.x,eyeShape.y-.075),vec2(.091,.045));
    float freckles=speckles(p.xy*58.,fwidth(p.x)*55.)+.53*speckles(p.xy*95.+36.,fwidth(p.x)*90.);
    tex*=1.-makeup.x*freckles*spot*vec3(.32,.54,.52);
    tex=mix(tex,tex*vec3(1.09,.75,.77),cheek*(.48+expression*.45));
    tex*=1.+lip*vec3(.06,-.07,-.04);
  }
  // Полутень теплее ключа. Блик зависит от положения камеры и зоны лица.
  float wrap=max(0.,(nl+.31)/1.31);
  if(body)visible=mix(visible,1.,vArm*.29);
  vec3 scatter=vec3(1.,.28,.17)*(.082*exp(-sq((nl+.015)*3.))+.13*nr*edge);
  if(body)scatter*=1.-.52*smoothstep(.011,.051,dist);
  // Полусфера задаёт оттенок неба и пола, яркость кожи сохраняем при смене места.
  vec3 amb=vec3(.32,.33,.365);
  #if NUM_HEMI_LIGHTS > 0
    vec3 hs=hemisphereLights[0].skyColor,hg=hemisphereLights[0].groundColor;
    hs/=max(.01,dot(hs,vec3(.3,.55,.15)));hg/=max(.01,dot(hg,vec3(.3,.55,.15)));
    amb*=mix(vec3(1.),mix(hg,hs,.5+.5*dot(N,hemisphereLights[0].direction)),.42);
  #endif
  vec3 lighting=amb+nf*C*.30+K*wrap*visible*.745+B*nr*(.24+1.05*edge);
  // Тёплый свет, прошедший через ткань. Смягчает тёмный стык по бедру.
  lighting=mix(lighting,lighting*vec3(1.,.945,.84)+vec3(.031,.012,.004),
    warmLining*uniformCloth);
  float spec=(.007+.014*cheek+.012*lip)*pow(shine,23.)+(.012+.048*cheek+.14*lip)*pow(shine,122.);
  // На тёмной коже уже пятно отражения и сильнее перенос света на край.
  float temple=oval(a,vec2(eyeShape.x+.051,eyeShape.y-.075),vec2(.078,.039));
  float film=head ? temple*.038+.021*lip+.012 : .009;
  spec+=film*pow(shine,mix(18.,34.,bodyShape.w))*(1.-uniformCloth);
  spec+=(.061*shoulder+.028*bone+.018*vArm)*pow(shine,mix(11.,23.,bodyShape.w));
  spec+=shoe*(.039*pow(shine,17.)+.101*pow(shine,89.));
  spec+=nail*(.055*pow(shine,18.)+.195*pow(shine,112.));
  vec3 ct=tex*(lighting+scatter*(1.-uniformCloth)) + K*spec*visible*makeup.y + B*nr*edge*.07*makeup.z;
  ct*=1.-vDetail.x*(1.-.91*softHem)*mix(vec3(.24,.28,.3),vec3(.52,.61,.64),body?1.:0.);
  return max(mix(ct,fiber,hair),vec3(0.));
}
`;

// Координата выреза считается один раз в покое по тем же центрам колец, что и у платья.
function surface(mesh, fit, id) {
  const geo=mesh.geometry, A=geo.attributes, t=fit.torso, f=mesh.userData.face;
  if(!f||!A._zone)return {cover(){},slip(){},gaze:new THREE.Vector2(),blink:{value:0},flush:{value:0}};
  const a=new Float32Array(A.position.count*3), sk=mesh.skeleton.bones;
  const keys=sk.map(x=>x.name.replace(/^mixamorig:?/,''));
  const arms=keys.map(n=>/^(Left|Right)(Arm|ForeArm|Hand)/.test(n));
  const ax=new V(),v=new V(),origin=new V();
  // Координата ползунка не равна длине рукава. Берём ту же шкалу,
  // что в крое, включая бретель, окат и манжету у запястья.
  const len=fit.armL.s.at(-1),cut={sleeve:0,drop:0};
  const upper=ax.fromArray(fit.bones.armL).distanceTo(v.fromArray(fit.bones.foreL))/len;
  // Спущенный рукав держится на двух резинках. Границы считаем при
  // загрузке, чтобы не создавать объекты в кадре при движении ручки.
  const starts=new Float32Array(21),ends=new Float32Array(21*101);
  for(let row=0;row<21;row++){
    cut.drop=row/20;
    for(let i=0;i<=100;i++){
      cut.sleeve=i/100;
      const span=sleeveSpan(cut,len,.53*len);
      starts[row]=span.a/len;
      ends[row*101+i]=span.b/len;
    }
  }
  const low=neckHeight(.25,[1,0,0,0],0,0,fit.levels)-CFG.underEdge;
  const rise=(fit.levels.neck-CFG.underEdge-low)*CFG.sideRise;
  function fromNeckline(top){
    // В старом стыке нет drop. По бокам вырез почти не зависит
    // от формы горловины. Восстанавливаем спуск из подъёма плеча.
    cut.drop=0;
    if(!top||!hasSleeve(cut))return 0;
    const height=clamp((max(top[16],top[48])-low)/rise),full=shoulderOf(cut);
    if(height>=full)return 0;
    let a=0,b=1;
    for(let j=0;j<8;j++){
      cut.drop=(a+b)*.5;
      if(shoulderOf(cut)>height)a=cut.drop;else b=cut.drop;
    }
    return mix((a+b)*.5,CFG.lowSleeve,smooth(.025,0,height/full));
  }
  function along(k,l,x,y,z){
    origin.fromArray(fit.bones[k]);ax.fromArray(fit.bones[l]).sub(origin);
    v.set(x,y,z).sub(origin);return v.dot(ax)/ax.lengthSq();
  }
  for(let i=0;i<A.position.count;i++){
    const x=A.position.getX(i),y=A.position.getY(i),z=A.position.getZ(i),n=i*3;
    let r=0;
    while(r<t.y.length-2&&t.y[r+1]<y)r++;
    const k=clamp((y-t.y[r])/(t.y[r+1]-t.y[r]));
    const cx=t.cx[r]*(1-k)+t.cx[r+1]*k,cz=t.cz[r]*(1-k)+t.cz[r+1]*k;
    a[n]=((Math.atan2(x-cx,z-cz)/TAU+1)%1)*64;
    let w=0;
    for(let j=0;j<4;j++)if(arms[A.skinIndex.getComponent(i,j)])w+=A.skinWeight.getComponent(i,j);
    const s=x>0?'L':'R';
    const u=along('arm'+s,'fore'+s,x,y,z),d=u<1?upper*u:upper+(1-upper)*along('fore'+s,'hand'+s,x,y,z);
    a[n+1]=A._zone.getX(i)!==0||y<.1||w>.52&&d>1.02?2:w>.03?clamp(d):0;
    a[n+2]=smooth(.07,.91,w);
  }
  geo.setAttribute('aCut',new THREE.BufferAttribute(a,3));
  if(!A._detail)geo.setAttribute('_detail',new THREE.BufferAttribute(new Uint8Array(A.position.count*4),4,true));
  const u={ edgeY:{value:new Float32Array(64)}, dress:{value:new THREE.Vector4(0,0,0,0)},
    faceFrame:{value:new V(...f.base)},skinTint:{value:new THREE.Color(f.skin)},irisTint:{value:new THREE.Color(f.iris)},
    bodyAlbedo:{value:new THREE.Color(f.albedo||f.skin)},
    lining:{value:new THREE.Vector4(0,0,0,0)},
    shoulderForm:{value:new THREE.Vector4(f.notch,f.band,f.hem||.73,(fit.levels.crotch+fit.levels.knee)*.5+.012)},
    armJoints:{value:new THREE.Vector4(fit.bones.foreL[0],fit.bones.foreL[1],fit.bones.handL[0],fit.bones.handL[1])},
    pieces:{value:new THREE.Vector2()},ankleX:{value:fit.bones.footL[0]},
    bodyShape:{value:new THREE.Vector4(fit.bones.armL[0],fit.bones.armL[1],fit.bones.toeL[2]-fit.bones.footL[2],id==='amara'?1:0)},
    lips:{value:new V(...f.mouth)},eyeShape:{value:new THREE.Vector4(...f.eye)},gaze:{value:new THREE.Vector2()},
    mouthOpen:{get value(){return mesh.morphTargetInfluences[2];}},lid:{value:0},expression:{value:0},makeup:{value:new V(id==='iris'?1:.1,id==='amara'?1.45:1,1)} };
  const old=mesh.material;
  const mat=new THREE.MeshLambertMaterial({map:old.map,side:THREE.DoubleSide});
  mat.name='Atelier · '+id;
  mat.map.anisotropy=4;
  function vertex(src,beauty){
    let vs=SURFACE_VS+src.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed -= normal * (${CFG.shrink.toFixed(5)}*underCloth());
    `);
    if(beauty){
      vs='attribute float _zone; attribute vec4 _detail; varying vec4 vRest, vDetail; varying float vArm; varying vec3 vComb, vForward; uniform vec3 faceFrame;\n'+vs;
      vs=vs.replace('#include <skinning_vertex>',`
        #include <skinning_vertex>
        vRest=vec4(position,_zone); vArm=aCut.z; vDetail=_detail;
        vec3 pH=(position-vec3(0.,faceFrame.x,faceFrame.z))/faceFrame.y;
        vec3 comb=vec3(0.,.78,-.31)-pH;
        if(_zone>1.5 && _zone<2.5)comb=mix(comb,vec3(.01,1.,.04),smoothstep(.08,.2,pH.z)*(1.-smoothstep(.47,.67,pH.y)));
        vComb=normalMatrix*mat3(skinMatrix)*comb;
        vForward=normalize(normalMatrix*mat3(skinMatrix)*vec3(0.,0.,1.));
      `);
    }
    return vs;
  }
  // На шее расстояние до подбородка больше, чем у прядей на висках.
  // Расширяем полутень только здесь, без размытия глаз и всего света сцены.
  const mask=THREE.ShaderChunk.shadowmask_pars_fragment
    .replace('float getShadowMask()', 'float getShadowMask(float penumbra)')
    .replace('directionalLight.shadowRadius,','directionalLight.shadowRadius*penumbra,');
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,u);
    shader.vertexShader=vertex(shader.vertexShader,true);
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',mask+'\n'+SURFACE_FS+'\nvoid main() {')
      .replace(/#include <lights_lambert_fragment>[\s\S]*?#include <envmap_fragment>/,
        `float underChin=(1.-smoothstep(.043,.106,abs(vRest.x)))
           *(1.-smoothstep(.022,.106,abs(vRest.y-faceFrame.x-.013)));
         vec3 outgoingLight=character(diffuseColor.rgb,normal,normalize(vViewPosition),getShadowMask(1.+1.82*underChin));`);
  };
  mat.customProgramCacheKey=()=> 'atelierHeroine';
  mesh.material=mat;old.dispose();
  const depth=mesh.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
  depth.onBeforeCompile=shader=>{
    shader.uniforms.edgeY=u.edgeY;shader.uniforms.dress=u.dress;
    shader.vertexShader=vertex(shader.vertexShader,false);
  };
  depth.customProgramCacheKey=()=> 'atelierHeroineDepth';
  function cover({top,bottom,sleeve=0,drop}={}){
    if(top)u.edgeY.value.set(top);
    else u.edgeY.value.fill(bottom==null?-2:fit.levels.waist);
    u.pieces.value.set(top?1:0,bottom==null?0:1);
    cut.sleeve=clamp(sleeve);cut.drop=drop==null?fromNeckline(top):clamp(drop);
    let start=0,end=-1;
    if(hasSleeve(cut)){
      const x=cut.sleeve*100,j=min(99,Math.floor(x)),y=cut.drop*20,k=min(19,Math.floor(y)),i=101*k+j;
      start=mix(starts[k],starts[k+1],y-k);
      end=mix(mix(ends[i],ends[i+1],x-j),mix(ends[i+101],ends[i+102],x-j),y-k);
    }
    u.dress.value.set(top||bottom!=null||sleeve>0?1:0,bottom??(top?fit.levels.waist:2),end,start);
  }
  const dye=new THREE.Color();
  function slip(color){
    if(color==null){u.lining.value.w=0;return;}
    dye.set(color);
    u.lining.value.set(dye.r,dye.g,dye.b,1);
  }
  return {cover,slip,gaze:u.gaze.value,blink:u.lid,flush:u.expression,get skirt(){return u.pieces.value.y;}};
}

// Каждый конец капсулы лежит в локальной системе своей кости. Радиусы по меркам
// конкретной модели, а не от единого манекена. Внешний код может хранить ссылку.
function colliders(b,fit,sole) {
  function row(ring,at){
    let k=0;
    const axis=ring.y||ring.s;
    for(let i=1;i<axis.length;i++)if(Math.abs(axis[i]-at)<Math.abs(axis[k]-at))k=i;
    return k;
  }
  function radius(ring,at){
    const k=row(ring,at);let r=0;
    for(let i=0;i<64;i++)r+=ring.r[k*64+i];
    return r/64;
  }
  const ends=[],t=fit.torso,l=fit.levels;
  function end(key,r,dx=0,dy=0,dz=0){
    ends.push({m:b[key].matrixWorld.elements,r,x:dx,y:dy,z:dz});
  }
  // Центры сечений могут отстоять от оси авторига на несколько сантиметров.
  function ring(key,data,at,r=radius(data,at)){
    const k=row(data,at),p=fit.bones[key],v=data.p;
    if(v)end(key,r,v[3*k]-p[0],v[3*k+1]-p[1],v[3*k+2]-p[2]);
    else end(key,r,data.cx[k]-p[0],at-p[1],data.cz[k]-p[2]);
  }
  ring('hips',t,l.hips+.064);
  ring('spine1',t,l.waist);
  ring('spine1',t,l.waist);
  ring('chest',t,l.bust);
  ring('chest',t,l.shoulder-.05,.095);
  end('neck',.044,0,.035,.01);
  end('head',.075,0,.047,.018);
  end('head',.091,0,fit.height-.094-fit.bones.head[1],0);
  for(const s of ['L','R']){
    const leg=fit.legs[s],arm=fit['arm'+s],len=arm.s.at(-1),sign=s==='L'?1:-1;
    ring('thigh'+s,leg,l.hips-.025);
    ring('shin'+s,leg,l.knee);
    ring('shin'+s,leg,l.knee-.053,radius(leg,l.knee-.097));
    ring('foot'+s,leg,.139,radius(leg,.205));
    ring('arm'+s,arm,.026,radius(arm,.08));
    ring('fore'+s,arm,len*.474);
    ring('fore'+s,arm,len*.57,radius(arm,len*.62));
    ring('hand'+s,arm,len);
    const ty=fit.bones['foot'+s][1];
    end('foot'+s,.045,0,.047-ty);
    end('foot'+s,.036,sign*.002,.036-ty,-sole.pivotZ-.008);
  }
  const out=new Float32Array(ends.length*4);
  return ()=>{
    for(let i=0;i<ends.length;i++){
      const e=ends[i],k=4*i,m=e.m;
      out[k]  =m[12]+m[0]*e.x+m[4]*e.y+m[8]*e.z;
      out[k+1]=m[13]+m[1]*e.x+m[5]*e.y+m[9]*e.z;
      out[k+2]=m[14]+m[2]*e.x+m[6]*e.y+m[10]*e.z;
      out[k+3]=e.r;
    }
    return out;
  };
}

const Q=THREE.Quaternion;
const {sin,cos,sqrt,abs,min,max}=Math;

const pulse=(a,b,c,d,t)=>smooth(a,b,t)*smooth(d,c,t);
const mix=(x,y,k)=>x+(y-x)*k;

// Две кости, заданный полюс сгиба. Цель в системе таза или грудной клетки.
// Решаем локально, до обновления matrixWorld. В кадре нет проходов по скелету на сустав.
function chain(root,mid,end) {
  const upper=mid.position.clone(),lower=end.position.clone(),a=upper.length(),b=lower.length();
  upper.normalize(); lower.normalize();
  const axis=new V(), bend=new V(), u=new V(), v=new V(),qa=new Q(),qb=new Q(),turn=new Q();
  return {length:a+b,solve(offset,pole,parent,roll=0,twist=0,orient=null){
    const d=clamp(offset.length(),abs(a-b)+1e-5,a+b-.00001);
    axis.copy(offset).normalize();
    bend.copy(pole).addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(a*a+d*d-b*b)/(2*d);
    u.copy(axis).multiplyScalar(along).addScaledVector(bend,sqrt(max(0,a*a-along*along)));
    v.copy(axis).multiplyScalar(d).sub(u).normalize();
    qa.setFromUnitVectors(upper,u.normalize());
    // Сгиб в плоскости локтя не меняет сторону при поднятой к лицу ладони.
    qb.setFromUnitVectors(lower,u).premultiply(turn.setFromUnitVectors(u,v));
    if(roll)qa.multiply(turn.setFromAxisAngle(upper,roll));
    if(twist)qb.multiply(turn.setFromAxisAngle(lower,twist));
    root.quaternion.copy(parent).invert().multiply(qa);
    mid.quaternion.copy(qa).invert().multiply(qb);
    if(orient)end.quaternion.copy(qb).invert().multiply(orient);
    return qb;
  }};
}

// Опорная точка меняется по ходу переката. При малом повороте dθ лодыжка
// проходит H(θ)·dθ по горизонтали, где H — высота над реальной подошвой.
// Интеграл готовим при загрузке, в кадре остаётся одна интерполяция.
function shoe(mesh,foot) {
  const heel=foot.getWorldPosition(new V()),meta=mesh.userData.face;
  const sole=(heel.x<0&&meta?.soleR)||meta?.sole||[-.04,0,.165,0];
  const n=250,zero=50,curve=new Float32Array(211);
  function height(sn,cs){
    let h=-1;
    for(let i=0;i<sole.length;i+=2)h=max(h,sole[i]*sn-sole[i+1]*cs);
    return heel.y*cs+h;
  }
  for(let i=1;i<curve.length;i++){
    const t=(i-zero-.5)/n;
    curve[i]=curve[i-1]+height(sin(t),cos(t))/n;
  }
  function roll(pitch){
    const u=clamp(pitch*n+zero,0,curve.length-1.00001),j=Math.floor(u);
    return mix(curve[j],curve[j+1],u-j)-curve[zero];
  }
  // При поднятой пятке именно вершина подошвы, а не условный центр стопы,
  // должна оказаться на оси вращения. У туфель разные длина и подъём.
  const sn=sin(CFG.pivotPitch),cs=cos(CFG.pivotPitch),pos=mesh.geometry.attributes.position;
  let x=0,z=.16,y0=Infinity;
  for(let i=0;i<pos.count;i++){
    if(pos.getX(i)*heel.x<=0||pos.getY(i)>.07)continue;
    const dy=pos.getY(i)-heel.y,dz=pos.getZ(i)-heel.z,y=dy*cs-dz*sn;
    if(y>=y0)continue;
    y0=y;x=pos.getX(i)-heel.x;z=dz*cs+dy*sn+roll(CFG.pivotPitch);
  }
  const c=cos(CFG.pivotYaw),s=sin(CFG.pivotYaw);
  return {height,roll,pivotX:-c*x-s*z,pivotZ:s*x-c*z};
}

function limb(mesh,b,key) {
  const sign=key==='L'?1:-1;
  const thigh=b['thigh'+key],shin=b['shin'+key],foot=b['foot'+key];
  const shoulder=b['shoulder'+key],arm=b['arm'+key],fore=b['fore'+key],hand=b['hand'+key];
  const leg=chain(thigh,shin,foot),reach=chain(arm,fore,hand),sole=shoe(mesh,foot);
  const a=new V(),pole=new V(),axis=new V(),anchor=new V(),end=new Q(),e=new THREE.Euler();
  // Базис ладони строится по пястным костям, а не по осям модели.
  // Это сохраняет направление сгиба пальцев при разном развороте исходных рук.
  const prefix=sign>0?'LeftHand':'RightHand',digits=[];
  const knuckle=k=>mesh.skeleton.bones.find(x=>x.name.endsWith(prefix+k));
  const digit=k=>knuckle(k)?.position||hand.position;
  const d=digit('Middle1').clone().add(digit('Middle2')).normalize();
  const palm=new V().crossVectors(d,a.subVectors(digit('Index1'),digit('Pinky1'))).normalize().multiplyScalar(sign);
  if(palm.lengthSq()<.5)palm.crossVectors(d,a.set(0,0,sign)).normalize();
  const frame=new THREE.Matrix4(),side=new V(),up=new V();
  function basis(forward,normal){
    side.crossVectors(normal,forward).normalize();
    return frame.makeBasis(forward,side,up.crossVectors(forward,side));
  }
  const inverse=new Q().setFromRotationMatrix(basis(d,palm)).invert();
  function aim(x,y,z){
    return new Q().setFromRotationMatrix(basis(a.set(x,y,z).normalize(),pole.set(0,0,-1))).multiply(inverse);
  }
  const joy=aim(-sign*.82,sign>0?.56:.49,sign>0?-.021:-.078);
  const wow=aim(-sign*.582,.805,-.1);
  const salute=new Q().setFromRotationMatrix(basis(a.set(-.088,1,.144).normalize(),pole.set(-.12,0,1))).multiply(inverse);
  const rollAxis=new V(0,0,1);
  const twist=new Q(),delta=new Q(),foreAxis=hand.position.clone().normalize(),target=new Q();
  const across=new V().crossVectors(palm,d).multiplyScalar(sign);
  const sweep=[.038,0,-.021,-.077,.39];
  for(const bone of mesh.skeleton.bones){
    const m=/^(?:mixamorig:?)?(Left|Right)Hand(Index|Middle|Ring|Pinky|Thumb)([123])$/.exec(bone.name);
    if(!m||m[1]!== (sign>0?'Left':'Right'))continue;
    const i=['Index','Middle','Ring','Pinky','Thumb'].indexOf(m[2]),j=+m[3];
    const dir=j===1?digit(m[2]+'2'):bone.position;
    const curl=new V().crossVectors(dir,i===4?digit('Index1'):palm).normalize();
    const flex=(i===4?.167:.157+i*.056)*(j===2?1.07:.67);
    // Угол каждой фаланги в собственной плоскости ладони. Исходная A-поза
    // с широко разведёнными пальцами не должна становиться позой покоя.
    const fan=sign*Math.atan2(dir.dot(across),dir.dot(d));
    const spread=j===1?sign*sweep[i]-fan:0;
    digits.push({bone,curl,flex,spread});
  }
  return {sole,
    support(p,root,rot,level){
      const pitch=p.angles.x,yaw=p.angles.y;
      const dz=sole.roll(pitch),height=sole.height(sin(pitch),cos(pitch));
      anchor.set(p.foot.x+sin(yaw)*dz,p.foot.y+height,p.foot.z+cos(yaw)*dz);
      if(level)anchor.applyQuaternion(level);
      a.copy(thigh.position).applyQuaternion(rot).add(root);
      axis.subVectors(anchor,a);
      const vertical=sqrt(max(.01,(leg.length-.0004)**2-axis.x**2-axis.z**2));
      return anchor.y+vertical-(a.y-root.y);
    },
    pose(p,root,rot,level){
      a.copy(thigh.position).applyQuaternion(rot).add(root);
      axis.subVectors(anchor,a);
      end.setFromEuler(e.set(p.angles.x,p.angles.y,0,'YXZ'));
      if(level)end.premultiply(level);
      leg.solve(axis,pole.set(sign*.125+p.angles.y,.025,1),rot,0,0,end);
      shoulder.rotation.set(0,-sign*p.shoulder.y,sign*p.shoulder.x);
      a.set(sign*p.hand.x,p.hand.y,p.hand.z).multiplyScalar(reach.length);
      pole.set(sign*p.elbow.x,p.elbow.y,p.elbow.z);
      const lower=reach.solve(a,pole,shoulder.quaternion,sign*p.shoulder.z,sign*p.wrist.y);
      hand.rotation.set(p.wrist.x,0,sign*p.wrist.z);
      const greet=p.emote.z,k=min(1,greet+max(p.emote.x,p.emote.y));
      if(k>0){
        // Пронацию отдаём предплечью. Кисти остаётся только сгиб запястья.
        const inward=p.emote.x+p.emote.y;
        if(inward)target.copy(joy).slerp(wow,p.emote.y/inward);
        if(greet){
          // Ладонь к залу. При смене клипа сохраняем последний угол кисти.
          delta.setFromAxisAngle(rollAxis,p.emote.w/greet).multiply(salute);
          if(inward)target.slerp(delta,greet/(greet+inward));else target.copy(delta);
        }
        delta.copy(lower).invert().multiply(target);
        const q=delta.x*foreAxis.x+delta.y*foreAxis.y+delta.z*foreAxis.z;
        end.set(q*foreAxis.x,q*foreAxis.y,q*foreAxis.z,delta.w).normalize();
        twist.identity().slerp(end,k);
        fore.quaternion.multiply(twist);
        hand.quaternion.slerp(twist.invert().multiply(delta),k);
      }
      for(let i=0;i<digits.length;i++){
        const d=digits[i];
        d.bone.quaternion.setFromAxisAngle(d.curl,d.flex*p.angles.z);
        if(d.spread)d.bone.quaternion.premultiply(delta.setFromAxisAngle(palm,d.spread*(.88+.113*p.angles.z)));
      }
    }};
}

function half() {
  return {foot:new V(),angles:new V(),hand:new V(),elbow:new V(),shoulder:new V(),wrist:new V(),emote:new THREE.Vector4(0,0,0,0)};
}
function pose(){
  const p={hips:new V(),tilt:new V(),back:new V(),head:new V(),left:half(),right:half()};
  p.parts=[p.hips,p.tilt,p.back,p.head,...Object.values(p.left),...Object.values(p.right)];
  return p;
}
function blend(a,b,t) {
  for(let i=0;i<a.parts.length;i++)a.parts[i].lerp(b.parts[i],t);
}

// Амплитуды нормированы на длину руки. Локти и кисти проводят разные дуги,
// ладони расслаблены. В спокойной стойке левый туфель на полшага впереди.
function hands(p,x,y,z,ex,ey,ez,twist,curl,tip){
  p.hand.set(x,y,z);p.elbow.set(ex,ey,ez);p.wrist.set(curl,twist,tip);
}
function lean(p,x,y,z,k) {
  p.set(mix(p.x,x,k),mix(p.y,y,k),mix(p.z,z,k));
}
function feet(p,s,phase) {
  // За полцикла тело действительно проезжает полшага. Для полёта — кривая
  // с той же производной в обеих точках касания.
  const x=(phase+(s>0?0:.5))%1,t=clamp((x-.5)*2),flight=sin(Math.PI*t)**2;
  const z=CFG.stride*(.25-x+smooth(0,1,t));
  const toe=pulse(.375,.57,.60,.84,x),heel=pulse(.77,.94,1,1.08,x)+smooth(.089,0,x);
  p.foot.set(s*(.044+.037*flight),.051*flight,z-.017);
  p.angles.set(.48*toe-.128*heel,s*.045,1);
}
// В reveal группа подъезжает до z=0 с торможением. Шаг укорачивается
// по оставшемуся расстоянию и доигрывается даже при ранней смене клипа на idle.
function stopStep(p,phase,z){
  const half=CFG.stride*.5;
  feet(p.left,1,phase);feet(p.right,-1,phase);
  if(z<-.5*half)return;
  const u=clamp(1+z/(.5*half)),s=smooth(0,1,u),fly=sin(Math.PI*u)**2;
  p.left.foot.set(.044,0,-.017-z);
  p.left.angles.set(0,.045,1);
  p.right.foot.set(-.044-.02*s-.036*fly,.057*fly,-.017-half-z+(half-.051)*s);
  p.right.angles.set(.48*pulse(-.5,.28,.39,1,u),-.045-.205*s,1);
}
function gesture(g,p,s,t) {
  const wave=sin(t*1.63+s*.48+g.offset);
  // В узком платье прибавка на свободную кисть зависит и от обхвата бёдер.
  // Пальцы чуть впереди бокового шва, локоть свободно опущен.
  const room=g.clothed*(1-g.spread);
  // Во время приветствия корпус склоняется к свободной руке.
  const roomRight=g.name==='wave'&&s<0?.052*(1-g.spread):0;
  const hx=.174+.011*wave+.258*g.spread+g.ease*room+roomRight;
  const hz=.135+.026*wave+.238*g.spread+.035*room;
  hands(p,hx,-sqrt(.963-hx*hx-hz*hz),hz,.24,-.3,-1,.82,-.075,.12+.01*g.spread);
  p.shoulder.set(.016*g.breath,.021,.09);
  p.foot.set(s>0?.044:-.064,0,s>0?-.017:-.068);
  p.angles.set(0,s>0?.045:-.25,.84+.1*wave);
  if(g.name==='idle2'){
    p.hand.x+=.014+s*.012*wave;
    p.shoulder.y+=.036*s;
  } else if(g.name==='walk'){
    const c=s*cos(TAU*g.phase-.12),swing=.078-.318*c;
    const dx=.149+.038*(1-c*c)+g.spread*.207+(.01+g.ease)*room;
    hands(p,dx,-sqrt(.966-dx*dx-swing*swing),swing,.4,-.23,-1,.69,-.055,.046);
    p.shoulder.set(.011,-.081*c,.17);
    feet(p,s,g.phase);
  } else if(g.name==='arms'){
    hands(p,.925,-.325-.035*wave,.104,.35,-1,-.47,.37,-.085,-.196);
    p.shoulder.set(.118,.031,.13);p.angles.z=.62;
  } else if(g.name==='pose1'){
    if(s>0)hands(p,.128,-.556,.237-.035*g.soft-.061*g.royal+.013*g.clothed,1,-.2,-.55,1.04,-.04,-.155);
    else hands(p,.552,-.732,.212,.9,-.35,-.84,.49,-.18,-.21);
    p.shoulder.y=-.088*s;
  } else if(g.name==='pose2'){
    if(s<0)hands(p,.104,.362,.394,.46,-1.44,.0,.48,.175,-.262);
    else hands(p,.339,-.875,.209,.68,-.34,-1,.75,-.176,-.123);
    p.shoulder.y=-.052*s;
  } else if(g.name==='pose3'){
    // Завершение выхода. При близком кадре ладонь остаётся над локтем,
    // обе кисти целиком в кадре даже при переносе веса.
    if(s>0)hands(p,.401,.35,.292,.611,-1,-.315,.792,-.147,-.501);
    else hands(p,.615,-.589,.222,.82,-1,-.267,.45,-.151,-.275);
    p.shoulder.set(s>0?.25:.05,.056,.09);
  }
  const bow=g.bow,peek=g.peek,joy=g.joy,wow=g.wow;
  p.emote.set(joy*g.tuck*(1-g.twirl),s>0?wow*(1-g.twirl):0,0,0);
  if(g.name==='wave'&&s>0){
    // Сначала ведёт локоть, затем запястье, за ним кончики пальцев.
    const phi=g.greet,lead=cos(phi+.51),lag=cos(phi-.16),weight=1-g.twirl;
    hands(p,.355+.066*lead,.313-.024*lead*lead,.263+.024*sin(phi),1.08,-1.23,-.27,.23,-.09,.035);
    // При подъёме руку разворачивает и плечо. Учитываем угол локтя
    // в исходной позе, иначе ладонь перекручивает предплечье Юны.
    p.shoulder.set(.152+.025*lead,.071,-.49-.36*g.soft+.27*g.royal);
    p.angles.z=.209+.087*sin(phi-.41);
    p.emote.z=weight;p.emote.w=-.452*lag*weight;
  }
  if(g.curtsy>0&&s<0){
    p.foot.x+=.094*g.curtsy;
    p.foot.y=.048*g.step;
    p.foot.z-=.242*g.curtsy;
    p.angles.x=.49*g.curtsy;
    p.angles.y+=.026*g.curtsy;
  }
  if(bow>0){
    lean(p.hand,.586,-.728,.229,bow);
    lean(p.elbow,1,-.31,-.9,bow);
    lean(p.wrist,-.146,.453,-.215,bow);
    p.shoulder.y+=.063*bow;
  }
  if(peek>0){
    lean(p.hand,.373+.11*s*g.scan,-.795,.32-.08*s*g.scan,peek);
    lean(p.elbow,.88,-.25,-1,peek);
    lean(p.wrist,-.16,.906,-.106,peek);
    p.shoulder.y+=.157*peek;
  }
  if(joy>0){
    // Раскрывает руки, собирает ладони у груди и вновь отпускает.
    const tuck=g.tuck;
    lean(p.hand,mix(.68,-.157,tuck),mix(-.48,-.205+.067*s+.032*g.bounce,tuck),mix(.391,.446-.066*s,tuck),joy);
    lean(p.elbow,.96,-1.54,-.54,joy);
    lean(p.wrist,.165,.22,-.13,joy);
    p.shoulder.x+=.093*joy;
    p.shoulder.y+=.13*tuck;p.angles.z-=.16*joy;
  }
  if(wow>0){
    if(s>0)lean(p.hand,-.092,.007,.395,wow);
    else lean(p.hand,.586,-.68,.289,wow);
    lean(p.elbow,1,-1.39,-.27,wow);
    lean(p.wrist,.116,.34,-.16,wow);
    p.shoulder.x+=.094*wow;
    p.shoulder.y+=.11*wow;
  }
  if(g.twirl>0){
    const v=g.twirl,a=s*g.direction;
    // Ускорение идёт от корпуса к кончикам пальцев. Ладони выходят
    // на полную ширину чуть позже раскрытия юбки и отхода камеры.
    const opening=smooth(.41,.89,g.opening);
    lean(p.hand,.711+.184*opening,.042+.128*a+.068*wave,.188+.162*a,v);
    lean(p.elbow,.63,-.82,-.392,v);
    // Пока локоть согнут, плечо поворачивается наружу. При раскрытии
    // возвращаем разворот кисти вместе с разгибанием предплечья.
    lean(p.wrist,-.057,mix(.66,.267,opening),-.217,v);
    lean(p.shoulder,.12,.02,mix(-.246,.159,opening),v);
  }
  if(g.plant>0){
    // Сначала левая нога переступает на ось. Правая сохраняет точку опоры
    // в мире до переноса веса, затем уходит за спину. На выходе — наоборот.
    const k=smooth(0,.61,g.plant),lift=smooth(.61,1,g.plant);
    if(s>0){
      lean(p.foot,g.sole.pivotX,0,g.sole.pivotZ,k);
      p.foot.y+=.034*4*k*(1-k);
      lean(p.angles,CFG.pivotPitch,CFG.pivotYaw,.52,k);
    }else{
      const delta=clamp(g.yaw-g.stepYaw,-1.2,1.2),c=cos(delta),sn=sin(delta);
      const x=p.foot.x,z=p.foot.z;
      p.foot.set(c*x-sn*z,p.foot.y,sn*x+c*z);
      p.angles.y-=delta;
      lean(p.foot,-.099,.044+.053*g.twirl,-.244,lift);
      lean(p.angles,.38+.124*g.twirl,-.32,.52,lift);
    }
  }
}

function collect(g,t,age,travel) {
  const name=g.name;
  g.phase=(travel/CFG.stride+.25)%1;
  g.walk=name==='walk'?1:0;
  g.breath=sin(t*1.99+g.offset)+.14*sin(t*3.98+g.offset);
  g.bow=name==='curtsy'?pulse(.045,.87,1.11,1.94,age):0;
  g.curtsy=name==='curtsy'?pulse(0,.64,1.24,2,age):0;
  g.step=g.curtsy*(1-g.curtsy)*4;
  g.peek=name==='look'?pulse(0,.51,1.3,1.9,age):0;
  g.scan=sin(age*3.42-1.42);
  g.joy=name==='happy'?pulse(0,.38,1.16,1.70,age):0;
  g.tuck=name==='happy'?pulse(.17,.61,1.02,1.56,age):0;
  g.bounce=sin(age*12.7-4.1);
  g.wow=name==='wow'?pulse(.014,.24,.944,1.6,age):0;
  g.greet=name==='wave'?age*CFG.waveRate:0;
}
function posture(p,g,t) {
  const w=g.walk,phase=g.phase*TAU,idle2=g.name==='idle2',tw=g.twirl;
  const po1=g.name==='pose1'?1:0,po2=g.name==='pose2'?1:0,po3=g.name==='pose3'?1:0;
  const swing=sin(t*.923+g.offset*.67),breath=g.breath,rock=sin(t*.69+g.offset);
  const shift=rock*.016+.006+po1*.016-po2*.024+po3*.003+(idle2?-.022:0);
  const {bow,peek,joy,wow,soft,royal}=g;
  const bowSide=.034*bow,dip=.093*bow+.013*joy*(1-g.bounce);
  p.hips.set(mix(shift+bowSide,.018*sin(phase),w),-.008-dip-.005*peek-.004*w+.002*breath,.019*bow+.012*peek);
  p.tilt.set(-.024+.016*breath,-.088+.036*swing-.064*po2+.16*po1,-shift*1.25+.035*bow);
  p.back.set(-.012-.024*breath+.238*bow+.122*peek-.054*wow-.035*royal,
    .08-.06*swing-.156*po1+.238*po2+.115*po3-.107*peek*g.scan,.048*swing+.07*po1-.092*po2+.084*joy-.089*po3);
  p.head.set(.028+.027*swing+.236*bow+.376*peek-.07*joy-.06*wow-.047*royal,
    .055*cos(t*1.37+g.offset)+.139*po1-.208*po2-.29*po3+.24*peek*g.scan+(idle2?.19:.0),
    -.025-.037*rock-.125*po1+.167*po2-.12*joy+.086*peek*g.scan+.088*wow);
  if(w){
    p.tilt.set(-.022,-.131*cos(phase),.048*sin(phase));
    p.back.set(.031+.011*sin(2*phase),.206*cos(phase),-.082*sin(phase));
    p.head.set(.002+.014*cos(phase*2)-.026*royal,-.056*cos(phase),.02*sin(phase));
  }
  if(g.name==='wave'){
    p.back.y-=.088;p.back.z+=.044+.014*cos(g.greet+.75);
    p.head.z+=.081-.017*cos(g.greet);p.head.x-=.042;
  }
  if(tw){
    const spot=clamp(-1.07*sin(g.yaw),-.647,.647);
    lean(p.hips,.003,.022,0,tw);
    lean(p.tilt,-.035,.053*g.direction,.019*g.direction,tw);
    lean(p.back,-.016,-.14*g.direction,-.059*g.direction,tw);
    lean(p.head,-.043,spot,.069*g.direction,tw);
  }
  p.head.z*=1-.27*soft;
  gesture(g,p.left,1,t);gesture(g,p.right,-1,t);
}

// Веки, улыбка, челюсть, губы, брови, румянец, наклон, кивок, взгляд по Y,
// асимметрия бровей, растерянность, взгляд по X и поворот головы.
const MOODS={
  neutral:[0,0,0,0,0,0,0,0,0,0,0,0,0],
  smile:[.048,.81,0,0,.113,.39,-.029,-.006,.006,0,0,0,0],
  joy:[.126,1,.81,0,.261,.87,-.065,-.028,.037,0,0,0,0],
  wow:[0,.09,.928,.918,.965,.35,.017,-.036,.016,0,0,0,0],
  shy:[.126,.648,0,.042,.044,.96,.095,.113,-.194,0,0,0,0],
  doubt:[.079,0,0,.129,0,.04,-.097,.042,.065,.98,0,.615,-.107],
  oops:[0,0,.397,.57,.45,.53,.105,.063,.078,0,.84,-.114,.062],
};
function mimic(mesh,group,fit,skin) {
  const values=mesh.morphTargetInfluences,m=new Float64Array(MOODS.neutral.length);
  const goal=m.slice(),speed=m.slice();
  let start=0,at=0,dur=0,target=null,ay=0,ax=0,gx=0,gy=0;
  const inv=new THREE.Matrix4(),local=new V();
  const face=mesh.userData.face;
  const eyeY=face?face.base[0]+face.base[1]*face.eye[1]:fit.height*.92;
  const eyeZ=face?face.base[2]+face.base[1]*face.eye[2]:.124;
  function set(name,sec,now,amount){
    // У числовой шкалы ноль — лёгкая улыбка, единица — открытая радость.
    const warm=typeof name==='number'||(amount!=null&&(name==='smile'||name==='joy'));
    if(warm){
      const k=clamp(typeof name==='number'?name:amount);
      for(let i=0;i<m.length;i++)goal[i]=mix(MOODS.smile[i],MOODS.joy[i],k);
    }else goal.set(MOODS[name]||MOODS.neutral);
    at=start=now;dur=sec;
    if(!(sec>0)){m.set(goal);speed.fill(0);dur=0;}
  }
  function approach(t){
    if(!dur)return;
    if(t-start>=dur){m.set(goal);speed.fill(0);dur=0;return;}
    // Точное решение пружины с критическим затуханием. При смене цели
    // сохраняются и значение, и скорость. Частые вызовы не замораживают улыбку.
    const dt=max(0,t-at),k=7.6/dur,e=Math.exp(-k*dt);
    at=t;
    for(let i=0;i<m.length;i++){
      const gap=m[i]-goal[i],s=speed[i]+k*gap;
      m[i]=goal[i]+e*(gap+dt*s);
      speed[i]=e*(speed[i]-k*dt*s);
    }
  }
  function apply(g,p,dt,t){
    approach(t);
    const happy=max(g.joy,g.twirl*.81);
    const strength=max(happy,g.wow,g.peek*.684,g.bow*.694);
    const auto=g.wow>0?MOODS.wow:g.bow>0?MOODS.shy:g.peek>0?MOODS.smile:MOODS.joy;
    const blush=mix(m[5],auto[5],strength);
    p.head.z+=mix(m[6],auto[6],strength);
    p.head.x+=mix(m[7],auto[7],strength);
    let pitch=0,yaw=0;
    if(target){
      group.updateWorldMatrix(true,false);
      local.copy(target).applyMatrix4(inv.copy(group.matrixWorld).invert());
      local.x-=p.hips.x;local.y-=eyeY+p.hips.y;local.z-=eyeZ+p.hips.z;
      // Точка на юбке бывает прямо под глазами и даже позади них.
      // Смягчаем азимут у вертикали, чтобы взгляд не метался от шва к шву.
      const z=max(local.z,.064,.30*abs(local.y));
      yaw=clamp(Math.atan2(local.x,z),-1.11,1.11);
      const down=-Math.atan2(local.y,Math.hypot(local.x,max(.36,local.z)));
      pitch=clamp(down-.32*max(0,down-.61),-.73,1.15);
    }
    const dampHead=1-Math.exp(-dt*9.1);
    const reading=smooth(.15,.83,pitch);
    ax=mix(ax,pitch*(.54-.201*reading),dampHead);ay=mix(ay,yaw*.562,dampHead);
    p.head.x+=ax;p.head.y+=ay+m[12]*(1-strength);
    // Глаза переводятся раньше поворота головы и ненадолго задерживаются
    // на предмете. Микросаккады в покое повторяются вместе с записью.
    const s=(t+g.offset)%7.317;
    const dart=pulse(.82,.89,1.28,1.4,s)-pulse(4.4,4.52,5.47,5.58,s);
    const ref=target?0:1-g.twirl;
    // Сомневаясь, отводит глаза в сторону, пока подбородок следует за тканью.
    const doubt=m[9]*(1-strength);
    const side=m[11]*(1-strength);
    const dx=(yaw-ay)*(1.51-.67*doubt)+g.peek*g.scan*.54+ref*(dart*.188+.052*sin(2.16*t))-.28*g.twirl*sin(g.yaw)+side;
    const dy=(ax-pitch)*(1.04-(.422+.081*doubt+.134*m[3])*reading)-.046*g.royal+mix(m[8],auto[8],strength)-g.peek*.32-.11*g.bow+ref*(.044*cos(t*2.39)-.05*dart);
    gx=damp(gx,clamp(dx,-.765,.765),31,dt);
    gy=damp(gy,clamp(dy,-.566,.48),29,dt);
    skin.gaze.set(gx,gy);
    const clock=t%10.817;
    const blink=max(pulse(.667,.742,.774,.91,clock),pulse(4.03,4.103,4.14,4.309,clock),
      pulse(4.369,4.44,4.452,4.574,clock)*.8,pulse(7.885,7.955,7.983,8.124,clock));
    const blinkLead=max(blink,g.bow**5*.85,g.joy*max(0,g.bounce)**4*.45);
    const squint=clamp(mix(m[0],auto[0],strength)+max(0,-gy)*.109);
    skin.blink.value=mix(squint,1,blinkLead);
    skin.flush.value=clamp(blush);
    if(values){
      values[0]=skin.blink.value;
      values[1]=clamp(mix(m[1],auto[1],strength)*(1-.16*g.soft));
      values[2]=clamp(mix(m[2],auto[2],strength)*(1-.1*g.soft)+g.joy*g.bounce*.061);
      values[3]=clamp(mix(m[3],auto[3],strength));
      values[4]=clamp(mix(m[4],auto[4],strength)*(1-blink*.88)+max(0,gy)*.35);
      if(values.length>=7){
        values[5]=clamp(m[9]*(1-strength));
        values[6]=clamp(m[10]*(1-strength));
      }
    }
  }
  return {set,apply,look(v){target=v;}};
}

export async function loadHeroine(id,{stage}={}) {
  const turn=(big)=>stage?.turn?.(big);   // между кусками сборки кадр отдаём игре
  const {group,mesh,fit,bones:b}=await model(id);
  await turn(true);group.name='heroine:'+id;
  mesh.geometry.computeBoundingSphere();mesh.boundingSphere=mesh.geometry.boundingSphere.clone();   // по нему three только сортирует; сам он счёл бы его по костям, а это десятки миллисекунд
  mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
  const skin=surface(mesh,fit,id);await turn();
  const expression=mimic(mesh,group,fit,skin);await turn();
  const left=limb(mesh,b,'L');await turn();const right=limb(mesh,b,'R');await turn();
  const caps=colliders(b,fit,left.sole),p=pose(),startPose=pose(),headPose={head:new V(),hips:p.hips},base=b.hips.position.clone();
  const g={name:'idle',twirl:0,plant:0,stepYaw:0,opening:0,sole:left.sole,spread:0,direction:1,soft:id==='yuna'?1:0,royal:id==='amara'?1:0,
    clothed:0,ease:.026*smooth(.88,1.01,fit.measure?.hips||.91),
    offset:id==='yuna'?1.82:id==='amara'?4.17:0};
  const travel=new V(),from=new V(),forward=new V();
  const levelFoot=new Q(),axisZ=new V(0,0,1);
  let start=0,now=0,rate=1,fade=0,done=null,spin=0,spread=0,moving=false,walkStart=null,runway=false,finishing=false,disposed=false;
  function play(name,{fade:f=.35,speed=1}={}){
    done?.();
    blend(startPose,p,1);
    if(runway&&(g.name==='walk'||finishing)&&abs(group.position.z)<.001){
      // Сцена может поставить группу в 0 и тут же включить поклон, минуя
      // последний update() walk. В начальную позу перехода берём завершённый шаг.
      stopStep(startPose,.25,0);
    }
    finishing=runway&&g.name==='walk'&&name==='idle'&&group.position.z>-.44&&group.position.z<-.001;
    g.name=name;start=now;rate=max(.01,speed);fade=f;
    if(name==='walk'){
      moving=false;walkStart=null;from.copy(group.position);forward.set(0,0,1).applyQuaternion(group.quaternion);
      runway=group.position.z<-.7&&forward.z>.999;
    }
    log('event','heroine.play',name);
    return new Promise(resolve=>{done=resolve;});
  }
  function update(dt,t) {
    if(disposed)return;
    now=t;
    const age=max(0,t-start),u=age*rate,dur=CFG.duration[g.name];
    if(done&&(dur?u>=dur:age>=fade)){
      const resolve=done;done=null;resolve();
    }
    if(g.plant===0||g.plant===1)g.stepYaw=group.rotation.y;
    if(spin)group.rotation.y+=spin*dt;
    g.yaw=group.rotation.y;
    const turning=abs(spin)>(g.plant>0?.36:.92);
    g.plant=clamp(g.plant+(turning?5.2:-3.86)*dt);
    if(abs(spin)>.02)g.direction=damp(g.direction,Math.sign(spin),13,dt);
    g.twirl=damp(g.twirl,smooth(.23,4.4,abs(spin)),spin?7.1:5.72,dt);
    g.opening=damp(g.opening,g.twirl,2.38,dt);
    g.spread=damp(g.spread,spread,10,dt);
    g.clothed=damp(g.clothed,skin.skirt||0,10,dt);
    const distance=travel.subVectors(group.position,from).dot(forward);
    if(abs(distance)>.0001)moving=true;
    if(walkStart===null)walkStart=t;
    collect(g,t,u,moving?max(0,distance):max(0,t-walkStart)*rate*CFG.walk);
    if(runway&&(moving||t===walkStart)&&(g.name==='walk'||finishing)){
      g.phase=(group.position.z/CFG.stride+.25+100)%1;
    }
    posture(p,g,t);
    if(age<fade){
      // При смене позы пальцы идут по дуге, огибая бедро на пути к талии.
      const k=1-smooth(0,fade,age),arc=k*(1-k)*.41;
      const l=abs(p.left.hand.y-startPose.left.hand.y);
      const r=abs(p.right.hand.y-startPose.right.hand.y);
      blend(p,startPose,k);
      p.left.hand.x+=arc*l;p.right.hand.x+=arc*r;
    }
    if(runway&&(moving||t===walkStart)&&(g.name==='walk'||finishing))stopStep(p,g.phase,group.position.z);
    if(finishing&&group.position.z>=-.00001)finishing=false;
    b.hips.position.copy(base).add(p.hips);
    const hip=b.hips.position,rot=b.hips.quaternion;
    b.hips.rotation.set(p.tilt.x,p.tilt.y,p.tilt.z,'YXZ');
    // На остановке сцена качает всю группу по Z. Пол остаётся горизонтальным.
    const level=group.rotation.z?levelFoot.setFromAxisAngle(axisZ,-group.rotation.z):null;
    hip.y=min(hip.y,left.support(p.left,hip,rot,level),right.support(p.right,hip,rot,level));
    const back=p.back;
    b.spine.rotation.set(.28*back.x,.21*back.y,.47*back.z);
    b.spine1.rotation.set(.34*back.x,.33*back.y,.31*back.z);
    b.chest.rotation.set(.38*back.x,.46*back.y,.22*back.z);
    left.pose(p.left,hip,rot,level);right.pose(p.right,hip,rot,level);
    const a=headPose.head.copy(p.head);
    expression.apply(g,headPose,dt,t);
    b.neck.rotation.set(.318*a.x,.34*a.y,.32*a.z,'YXZ');
    b.head.rotation.set(.682*a.x,.66*a.y,.68*a.z,'YXZ');
    group.updateMatrixWorld(true);
    caps();
  }
  const h={id,group,mesh,fit,stride:CFG.stride,bones:b,play,update,capsules:caps,
    can(name){return Object.hasOwn(CFG.duration,name);},
    spin(w){spin=w;},arms(k){spread=clamp(k);},face(f,dur=.24,amount){expression.set(f,dur,now,amount);},look:expression.look,cover:skin.cover,slip:skin.slip,
    dispose(){
      disposed=true;done?.();done=null;group.removeFromParent();
      mesh.geometry.dispose();mesh.material.map?.dispose();mesh.material.dispose();
      mesh.customDepthMaterial?.dispose();mesh.skeleton.dispose();
    }};
  update(0,0);
  return h;
}
