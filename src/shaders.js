// 所有着色器。主通道在低分辨率下逐像素做正交光线步进（SDF），
// 泡泡是真 3D 的可形变薄膜壳：前、后两层膜各自算薄膜干涉色，再合成。
export const MAX_BUBBLES = 72;

export const VS_QUAD = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FS_SCENE = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) out vec4 oCol;
layout(location=1) out vec4 oAux;

const int N = ${MAX_BUBBLES};
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;      // cx, cy, zoom
uniform int uCount;
uniform vec4 uA[N];     // x, y, z, R
uniform vec4 uB[N];     // 拉伸轴 xyz, 拉伸量 s
uniform vec4 uC[N];     // 抖动幅度, 抖动相位, seed, 自旋角
uniform vec4 uD[N];     // 破裂方向 xyz, 破洞张角(<0 表示未破)
uniform vec4 uE[N];     // 管口 xy, 颈部强度, 颈部半径
uniform vec4 uF[N];     // 基础光程差, 湍流, 透明度, 重力分层
uniform vec4 uDent[N*4];// 接触压平面: 法线 xyz, 到球心距离
uniform vec4 uG[N];     // 配方A行, 配方B行, B的占比, 花瓣数
uniform vec4 uH[N];     // 花瓣幅度, 花瓣相位, -, -
uniform vec3 uPoke;     // 工具头 xy, 触碰球半径：轻碰时在膜上压出一个凹坑
uniform sampler2D uBg;  // 泡泡后面的一切（背景画 + 罐子 + 工具）
uniform float uNRec;
uniform vec3 uKey;      // 主光颜色
uniform float uBand;    // 色带量化步长 (nm)
uniform float uLutMax;
uniform sampler2D uLUT;

float gPx;
vec3 gC; float gR; vec3 gAx; float gS; float gWob; float gWobPh; float gSeed; float gSpin;
vec3 gPopDir; float gPopAng; vec2 gTip; float gNeck; float gNeckR;
float gPokeOn; float gRowA; float gRowB; float gMix; float gLobeN; float gLobe; float gLobePh;
float gMixN; vec3 gQ; vec3 gP1;
float gOpd; float gTurb; float gAlpha; float gGrav; float gSa; float gSp;
vec4 gDent[4];

// ---------- 工具 ----------
float bayer4(vec2 p){
  ivec2 i = ivec2(mod(floor(p), 4.0));
  const float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[i.x + i.y*4] + 0.5) / 16.0;
}
// 只在色阶边界附近 w 宽度内抖动，其余保持干净的平涂色块
float qd(float v, vec2 pix, float w){ return floor(v + 0.5 + (bayer4(pix) - 0.5)*w); }
float hash11(float p){ p = fract(p*0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash31(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash31(i), hash31(i+vec3(1,0,0)), f.x),
                 mix(hash31(i+vec3(0,1,0)), hash31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i+vec3(0,0,1)), hash31(i+vec3(1,0,1)), f.x),
                 mix(hash31(i+vec3(0,1,1)), hash31(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){
  float a = 0.5, s = 0.0;
  for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03 + vec3(17.1,3.7,9.2); a *= 0.5; }
  return s;
}
float smin(float a, float b, float k){ float h = clamp(0.5+0.5*(b-a)/k, 0.0, 1.0); return mix(b,a,h) - k*h*(1.0-h); }
float smax(float a, float b, float k){ return -smin(-a,-b,k); }

// ---------- 泡泡形状 ----------
void loadBubble(int i){
  gC = uA[i].xyz; gR = uA[i].w;
  gAx = uB[i].xyz; gS = uB[i].w;
  gWob = uC[i].x; gWobPh = uC[i].y; gSeed = uC[i].z; gSpin = uC[i].w;
  gPopDir = uD[i].xyz; gPopAng = uD[i].w;
  gTip = uE[i].xy; gNeck = uE[i].z; gNeckR = abs(uE[i].w); gPokeOn = uE[i].w < 0.0 ? 1.0 : 0.0;
  gOpd = uF[i].x; gTurb = uF[i].y; gAlpha = uF[i].z; gGrav = uF[i].w;
  gSa = 1.0 + gS; gSp = inversesqrt(gSa);
  gRowA = uG[i].x; gRowB = uG[i].y; gMix = uG[i].z; gLobeN = uG[i].w;
  gLobe = uH[i].x; gLobePh = uH[i].y;
  for(int j=0;j<4;j++) gDent[j] = uDent[i*4+j];
}
vec3 unstretch(vec3 q){ float al = dot(q, gAx); return (q - al*gAx)/gSp + gAx*(al/gSa); }
float wobf(vec3 d){
  float t = gWobPh, s = gSeed*6.283;
  return 0.5*sin(dot(d, vec3(2.1,1.3,0.7))*2.0 + t + s)
       + 0.3*sin(dot(d, vec3(-1.2,2.3,1.1))*3.0 - t*1.37 + s*1.7)
       + 0.2*sin(dot(d, vec3(0.6,-1.4,2.2))*4.0 + t*1.71 + s*2.3);
}
float sdf(vec3 p){
  vec3 q = p - gC;
  vec3 u = unstretch(q);
  float l = length(u);
  vec3 d = u / max(l, 1e-4);
  float r = gR*(1.0 + gWob*wobf(d));
  float lip = 1.0;
  if(abs(gLobe) > 0.004){
    // 星形：屏幕平面内的 N 瓣起伏，向前后两极收敛
    r *= 1.0 + gLobe*cos(gLobeN*atan(d.y, d.x) + gLobePh)*(1.0 - d.z*d.z);
    lip = inversesqrt(1.0 + gLobe*gLobe*gLobeN*gLobeN);
  }
  float dist = (l - r)*min(gSa, gSp)*lip;
  if(gNeck > 0.001){
    // 吹的时候泡泡通过一段渐粗的“颈”连在管口上，形成梨形
    vec3 tp = mix(gC, vec3(gTip, gC.z), gNeck);
    vec3 ab = gC - tp;
    float h = clamp(dot(p-tp, ab)/max(dot(ab,ab),1e-4), 0.0, 1.0);
    float rr = mix(gNeckR, gR*0.62, h);
    float dn = length(p - tp - ab*h) - rr;
    dist = smin(dist, dn, gR*0.4);
  }
  for(int j=0;j<4;j++){
    vec4 dn = gDent[j];
    if(dn.w < 1e4) dist = smax(dist, dot(q, dn.xyz) - dn.w, gR*0.10);
  }
  if(gPokeOn > 0.5) dist = smax(dist, uPoke.z - length(p - vec3(uPoke.xy, gC.z)), 3.0);
  return dist;
}
bool march(vec3 ro, vec3 rd, float tmax, out vec3 p){
  float t = 0.0;
  for(int i=0;i<56;i++){
    p = ro + rd*t;
    float d = sdf(p);
    if(d < 0.03*gPx) return true;
    t += d*0.8;
    if(t > tmax) break;
  }
  return false;
}
vec3 calcN(vec3 p){
  float e = 0.3*gPx; vec2 k = vec2(1.0,-1.0);
  return normalize(k.xyy*sdf(p+k.xyy*e) + k.yyx*sdf(p+k.yyx*e) + k.yxy*sdf(p+k.yxy*e) + k.xxx*sdf(p+k.xxx*e));
}

// ---------- 油膜厚度场 ----------
// 重力分层（上薄下厚）+ 域扭曲噪声（膜内流动的漩涡），返回光程差 nm
vec3 fbm3(vec3 p){
  return vec3(fbm(p), fbm(p.zxy + vec3(4.7, 1.3, 8.1)), fbm(p.yzx + vec3(8.3, 2.1, 5.4))) - 0.47;
}
float filmOPD(vec3 dir, vec3 wdir){
  float sc = clamp(gR/26.0, 0.35, 1.25);
  float cs = cos(gSpin), sn = sin(gSpin);
  vec3 q = vec3(cs*dir.x + sn*dir.z, dir.y, -sn*dir.x + cs*dir.z);
  float tt = uTime;
  vec3 so = vec3(gSeed*13.7, gSeed*7.3, gSeed*3.1);
  // 两级域扭曲：大尺度的褶皱 + 小一级的卷须，形成大理石纹
  vec3 w1 = fbm3(q*0.62 + so + vec3(0.0, tt*0.07, tt*0.03));
  vec3 p1 = q + w1*gTurb*1.9;
  vec3 w2 = fbm3(p1*1.2 + so.yzx + vec3(tt*0.05, -tt*0.06, 0.0));
  // 分层坐标：上薄下厚，被流动扭成波浪状的层理
  float y = wdir.y + (w1.y*2.4 + w2.y*1.1)*gTurb;
  float n = fbm(p1*vec3(0.8, 1.45, 0.8) + w2*gTurb*1.6 + so) - 0.47;
  gQ = q; gP1 = p1;
  gMixN = fbm(p1*1.25 + w2*1.2 + so.zyx*1.7);      // 两种泡泡水在膜里搅在一起的花纹
  return gOpd + sc*(-gGrav*y + 500.0*n);
}

// 一层膜的着色。返回 rgb=发光色(显示空间), a=对后方的遮挡
vec4 shadeFilm(vec3 p, vec3 n, float isBack, vec2 pix){
  vec3 q = p - gC;
  vec3 dir = normalize(unstretch(q));
  float rim = 0.0;
  if(gPopAng >= 0.0){
    float ang = acos(clamp(dot(dir, gPopDir), -1.0, 1.0));
    float edge = gPopAng + (vnoise(dir*4.5 + gSeed*9.0) - 0.5)*0.7*smoothstep(0.0, 0.5, gPopAng);
    if(ang < edge) return vec4(0.0);
    rim = 1.0 - smoothstep(0.0, 0.13, ang - edge);
  }
  vec3 nn = isBack > 0.5 ? -n : n;
  float cosI = clamp(abs(n.z), 0.0, 1.0);
  float sinT = sqrt(1.0 - cosI*cosI)/1.33;
  float cosT = sqrt(1.0 - sinT*sinT);
  float opd0 = filmOPD(dir, normalize(q));
  // 选配方：混合时按搅拌花纹把两种泡泡水分成一块一块
  float sel = smoothstep(0.30, 0.64, gMixN) + (bayer4(pix) - 0.5)*0.06;
  float row = (gMix > 0.004 && sel < gMix) ? gRowB : gRowA;
  int fx = row > 6.5 && row < 7.5 ? 1 : row > 8.5 && row < 9.5 ? 2 : row > 9.5 && row < 10.5 ? 3 : row > 7.5 && row < 8.5 ? 4 : 0;
  if(fx == 3) opd0 += 460.0*(fbm(vec3(gQ.x*5.5, gQ.y*0.45 + uTime*0.12, gQ.z*5.5) + gSeed*5.0) - 0.47);  // 极光：竖向光幕
  float opd = max(opd0, 0.0)*mix(1.0, cosT, 0.45);
  float bq = qd(opd/uBand, pix, isBack > 0.5 ? 0.0 : 0.2)*uBand;
  vec3 film = texture(uLUT, vec2(bq/uLutMax, (row + 0.5)/uNRec)).rgb;
  float boost = 0.0;
  if(fx == 1){
    // 黑欧泊：深色基底上一块块随视角闪烁的彩斑
    vec3 cell = floor(gP1*6.5 + gSeed*3.0);
    float h = hash31(cell);
    float flash = step(0.5, h)*step(-0.35, sin(uTime*1.3 + h*40.0 + dir.x*3.0));
    vec3 play = texture(uLUT, vec2((350.0 + hash31(cell + 7.0)*1300.0)/uLutMax, 0.5/uNRec)).rgb;
    film = mix(film, play, flash);
    boost = 0.25*flash;
  } else if(fx == 2){
    // 银河：膜里嵌着会眨眼的星星
    float K = clamp(gR/gPx*0.42, 5.0, 26.0);
    vec3 sc = dir*K; vec3 ci = floor(sc);
    float h = hash31(ci + gSeed*11.0);
    if(h > 0.90 && length(fract(sc) - 0.5) < 0.34 && sin(uTime*(1.5 + 3.0*h) + h*60.0) > -0.3){ film = vec3(1.0); boost = 0.6; }
  } else if(fx == 4){
    film = mix(film*0.86, vec3(0.62, 0.82, 1.0), 0.45*(1.0 - cosI));   // 月光石：掠射处泛蓝的乳光
  }
  vec3 r = reflect(vec3(0.0,0.0,-1.0), nn);
  float fres = pow(1.0 - cosI, 2.2);
  float sky = smoothstep(-0.7, 0.8, r.y);   // 上半映天光；背面膜正好相反，形成底部的反光月牙
  float I = isBack > 0.5 ? 0.10 + 0.34*sky + 0.8*fres : 0.50 + 0.20*sky + 1.0*fres;
  I = qd(I*5.0, pix, isBack > 0.5 ? 0.0 : 0.25)/5.0;
  vec3 c = film*(I + boost);

  // 主光源：一扇带窗棂的“窗”，在曲面上自然弯曲；背面膜上会出现倒置的小反射
  vec3 L = normalize(vec3(-0.50, 0.58, 0.64));
  vec3 T = normalize(cross(vec3(0.0,1.0,0.0), L));
  vec3 Bv = cross(L, T);
  float rl = dot(r, L);
  float win = 0.0;
  if(rl > 0.0){
    vec2 ab = vec2(dot(r,T), dot(r,Bv))/rl;
    if(abs(ab.x) < 0.36 && abs(ab.y) < 0.46){
      win = 1.0;
      if(gR*gPx > 0.0 && gR/gPx > 15.0 && (abs(ab.x) < 0.045 || abs(ab.y) < 0.045)) win = 0.0;
    }
  }
  c = mix(c, uKey, win*(isBack > 0.5 ? 0.38 : 1.0));
  c = mix(c, vec3(1.0), rim);
  float a = 0.16 + 0.26*I + 0.5*win;
  if(isBack > 0.5){ a *= 0.5; }
  return vec4(c*gAlpha, a*gAlpha);
}

void main(){
  vec2 pix = gl_FragCoord.xy;
  gPx = 1.0/uCam.z;
  vec2 w = uCam.xy + (pix - uRes*0.5)*gPx;
  vec3 col = texelFetch(uBg, ivec2(pix), 0).rgb;
  float bgL = dot(col, vec3(0.3, 0.55, 0.15));
  float id = 0.0;
  float flag = 0.0;

  for(int i=0;i<N;i++){
    if(i >= uCount) break;
    vec4 A = uA[i];
    vec2 dxy = w - A.xy;
    float bound = A.w*1.7 + 2.0;
    if(dot(dxy,dxy) > bound*bound) continue;
    loadBubble(i);
    vec3 pF, pB;
    if(!march(vec3(w, gC.z + bound), vec3(0.0,0.0,-1.0), 2.0*bound, pF)){
      // 轮廓外一圈带自身色调的抖动光晕
      float hd = sdf(vec3(w, gC.z))/gPx;
      if(hd < 5.0 && gPopAng < 0.0 && id < 0.5){
        vec3 tint = texture(uLUT, vec2(gOpd/uLutMax, (gRowA + 0.5)/uNRec)).rgb;
        float g = 1.0 - hd/5.0;
        col += tint*0.20*g*step(bayer4(pix), g*0.85)*gAlpha*(1.0 - 0.6*bgL);
      }
      continue;
    }
    march(vec3(w, gC.z - bound), vec3(0.0,0.0,1.0), 2.0*bound, pB);
    vec3 nF = calcN(pF), nB = calcN(pB);
    vec4 sb = shadeFilm(pB, nB, 1.0, pix);
    vec4 sf = shadeFilm(pF, nF, 0.0, pix);
    if(sf.a > 0.0){
      // 透过泡泡看到的背景：像一枚弱透镜，越靠边越向内弯
      vec2 off = -nF.xy*(1.0 - nF.z)*(gR/gPx)*0.42;
      vec3 rb = texelFetch(uBg, ivec2(clamp(pix + off, vec2(0.0), uRes - 1.0)), 0).rgb;
      col = mix(col, rb, gAlpha);
    }
    // 暗背景上膜色是「加」上去的光；亮背景上再这么加只会泛白发浅，
    // 所以背景越亮越改成「染」：先用膜色给透过来的背景染色并压暗一点，膜本身更不透明、更饱和
    float bl = smoothstep(0.22, 0.7, dot(col, vec3(0.3, 0.55, 0.15)));
    float k = 1.0 - 0.3*bgL;
    for(int pass = 0; pass < 2; pass++){
      vec4 s4 = pass == 0 ? sb : sf;
      if(s4.a <= 0.0) continue;
      vec3 fc = s4.rgb;
      float fl = dot(fc, vec3(0.3, 0.55, 0.15));
      fc = max(mix(vec3(fl), fc, 1.0 + 0.7*bl), 0.0);                    // 提饱和
      vec3 hue = fc/max(max(fc.r, max(fc.g, fc.b)), 1e-3);
      col *= mix(vec3(1.0), hue*0.92, 0.55*bl*gAlpha*(pass == 0 ? 0.6 : 1.0));
      float aa = min(0.88, s4.a*(1.0 + 1.1*bl));
      col = col*(1.0 - aa) + fc*k*(1.0 + 0.35*bl);
    }
    if(sb.a + sf.a > 0.0){ id = float(i+1); flag = sf.a > 0.0 ? 1.0 : 0.5; }
  }

  // 高光处的十字星闪
  for(int i=0;i<N;i++){
    if(i >= uCount) break;
    vec4 A = uA[i];
    if(A.w/gPx < 9.0 || uD[i].w >= 0.0 || uE[i].z > 0.5) continue;
    float ph = fract(uTime*0.31 + uC[i].z*7.13);
    if(ph > 0.16) continue;
    float k = 1.0 - abs(ph/0.16*2.0 - 1.0);
    vec2 gp = A.xy + A.w*0.60*normalize(vec2(-0.50, 0.58));
    vec2 dd = abs(floor((w - gp)/gPx + 0.5));
    float arm = floor(1.0 + k*min(4.0, A.w/gPx*0.16) + 0.5);
    if((dd.x < 0.5 && dd.y <= arm) || (dd.y < 0.5 && dd.x <= arm)) col = vec3(1.0);
  }

  oCol = vec4(clamp(col, 0.0, 1.0), 1.0);
  oAux = vec4(id/255.0, flag, bgL, 1.0);
}`;

// ---------- 背景通道：场景画 + 调色 + 氛围光点 + 道具层 ----------
export const FS_BG = `#version 300 es
precision highp float;
precision highp int;
out vec4 oCol;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCam;
uniform sampler2D uSceneA; uniform sampler2D uSceneB; uniform sampler2D uProps;
uniform float uProcA; uniform float uProcB;      // 1 = 程序化夜空
uniform vec4 uGradeA; uniform vec4 uGradeB;      // 压暗, 饱和度, 染色量, 暗角
uniform vec3 uTintA; uniform vec3 uTintB;
uniform vec4 uMoteA; uniform vec4 uMoteB;        // rgb, 数量
uniform float uXfade;
uniform float uSoft;                              // 背景柔化 0..1：虚焦 + 压暗 + 降饱和，把舞台让给泡泡

// ---------- 工具 ----------
float bayer4(vec2 p){
  ivec2 i = ivec2(mod(floor(p), 4.0));
  const float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[i.x + i.y*4] + 0.5) / 16.0;
}
// 只在色阶边界附近 w 宽度内抖动，其余保持干净的平涂色块
float qd(float v, vec2 pix, float w){ return floor(v + 0.5 + (bayer4(pix) - 0.5)*w); }
float hash11(float p){ p = fract(p*0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }

// ---------- 背景 ----------
vec3 ramp(float t){
  vec3 c0 = vec3(0.027, 0.035, 0.125);
  vec3 c1 = vec3(0.090, 0.075, 0.290);
  vec3 c2 = vec3(0.215, 0.115, 0.420);
  vec3 c3 = vec3(0.440, 0.200, 0.520);
  vec3 c4 = vec3(0.720, 0.360, 0.560);
  t = clamp(t, 0.0, 1.0);
  if(t < 0.30) return mix(c0, c1, t/0.30);
  if(t < 0.62) return mix(c1, c2, (t-0.30)/0.32);
  if(t < 0.86) return mix(c2, c3, (t-0.62)/0.24);
  return mix(c3, c4, (t-0.86)/0.14);
}
vec3 nightSky(vec2 pix){
  vec2 uv = pix/uRes;
  float g = 1.0 - uv.y + 0.10*sin(uv.x*3.1 + 0.6) * (1.0-uv.y);
  float levels = 14.0;
  float gq = qd(g*levels - 0.5, pix, 0.55)/levels;
  vec3 col = ramp(gq*0.92);
  // 柔焦光斑
  for(int k=0;k<10;k++){
    float fk = float(k);
    vec2 c = vec2(hash11(fk*3.17+0.3), hash11(fk*5.71+1.9))*uRes;
    c += vec2(sin(uTime*0.07 + fk*1.9), cos(uTime*0.05 + fk*2.7))*9.0;
    c -= (uCam.xy - uRes*0.5)*0.15;
    float rad = 9.0 + 26.0*hash11(fk*9.13+4.2);
    float d = length(pix - c);
    if(d < rad){
      vec3 bc = mix(vec3(0.55,0.45,0.95), vec3(0.95,0.55,0.80), hash11(fk*2.3+7.7));
      bc = mix(bc, vec3(0.45,0.85,0.95), step(0.66, hash11(fk*6.1+2.2)));
      float a = 0.055 + 0.05*step(rad-1.5, d);
      a *= 0.6 + 0.4*sin(uTime*0.4 + fk*4.0);
      col += bc*a*step(bayer4(pix+fk)*0.6, 0.5);
    }
  }
  // 星点
  vec2 sp = pix - (uCam.xy - uRes*0.5)*0.08;
  vec2 cell = floor(sp/19.0);
  float h = hash21(cell);
  if(h > 0.42){
    vec2 spos = (cell + vec2(hash21(cell+3.1), hash21(cell+7.7))*0.8 + 0.1)*19.0;
    vec2 dd = abs(floor(sp) - floor(spos));
    float tw = 0.5 + 0.5*sin(uTime*(1.0+2.5*hash21(cell+1.3)) + h*40.0);
    float big = step(0.86, h)*step(0.55, tw);
    float on = step(dd.x+dd.y, 0.5) + big*step(dd.x+dd.y, 1.5)*step(min(dd.x,dd.y), 0.5);
    float br = (0.25 + 0.75*floor(tw*3.0+0.5)/3.0) * (0.35 + 0.65*uv.y);
    col = mix(col, vec3(0.92,0.90,1.0), clamp(on,0.0,1.0)*br);
  }
  return col;
}


vec3 sceneCol(sampler2D tex, float proc, vec4 grade, vec3 tint, vec4 mote, vec2 pix){
  vec3 c;
  if(proc > 0.5){
    // 程序夜空；场景自己画的东西（透明底）盖在上面
    vec4 o = texelFetch(tex, ivec2(pix), 0);
    c = mix(nightSky(pix), o.rgb, o.a);
  } else {
    ivec2 ip = ivec2(pix), mx = ivec2(uRes) - 1;
    c = texelFetch(tex, ip, 0).rgb;
    if(uSoft > 0.0){
      // 虚焦：两圈共 12 个采样的圆盘模糊，之后再分级，保持像素画的块面感
      float rad = 1.5 + 6.5*uSoft;
      vec3 acc = c; 
      for(int k=0;k<12;k++){
        float a = float(k)*0.5236 + (k >= 6 ? 0.26 : 0.0);
        float rr = k >= 6 ? rad : rad*0.5;
        acc += texelFetch(tex, clamp(ip + ivec2(floor(vec2(cos(a), sin(a))*rr + 0.5)), ivec2(0), mx), 0).rgb;
      }
      c = acc/13.0;
    }
    // 梦幻调色：整体略压暗（让泡泡更亮）、提饱和、暗部染上一层色、四角收暗
    float l = dot(c, vec3(0.3, 0.55, 0.15));
    c = mix(vec3(l), c, grade.y);
    c = mix(c, c*tint*1.25 + tint*0.04, grade.z*(1.0 - l*0.6));
    c *= grade.x;
    vec2 uv = pix/uRes - 0.5;
    c *= 1.0 - grade.w*qd(dot(uv, uv)*2.2*6.0, pix, 0.6)/6.0;
    if(uSoft > 0.0){
      float l2 = dot(c, vec3(0.3, 0.55, 0.15));
      c = mix(vec3(l2), c, 1.0 - 0.30*uSoft) * (1.0 - 0.42*uSoft);
      c = mix(c, c*vec3(0.80, 0.84, 1.12), 0.5*uSoft);          // 往夜色里偏一点
      float L = 22.0;
      c = floor(c*L + 0.5 + (bayer4(pix) - 0.5)*0.9)/L;
    }
  }
  // 氛围光点：缓缓上飘、一明一灭（萤火虫 / 花粉 / 星屑）
  for(int k=0;k<40;k++){
    if(float(k) >= mote.a) break;
    float fk = float(k);
    float sp = 2.0 + 5.0*hash11(fk*1.7 + 0.2);
    vec2 p = vec2(hash11(fk*3.3 + 1.1)*uRes.x + 9.0*sin(uTime*0.4 + fk*2.1),
                  mod(hash11(fk*5.9 + 2.7)*uRes.y + uTime*sp, uRes.y - 34.0) + 34.0);
    vec2 d = abs(floor(pix) - floor(p));
    float tw = 0.5 + 0.5*sin(uTime*(1.2 + 2.0*hash11(fk*4.1)) + fk*7.0);
    if(tw < 0.35) continue;
    float big = step(0.7, hash11(fk*8.3))*step(0.75, tw);
    if(d.x + d.y < 0.5) c = mix(c, vec3(1.0), 0.85);
    else if(d.x + d.y < 1.5 && (big > 0.5 || tw > 0.6)) c = mix(c, mote.rgb, big > 0.5 ? 0.75 : 0.35);
    else if(big > 0.5 && max(d.x, d.y) < 2.5 && min(d.x, d.y) < 0.5) c = mix(c, mote.rgb, 0.4);
  }
  return c;
}

void main(){
  vec2 pix = gl_FragCoord.xy;
  vec3 c = sceneCol(uSceneA, uProcA, uGradeA, uTintA, uMoteA, pix);
  if(uXfade > 0.0){
    // 换场景：从画面中心向外的像素化溶解
    float th = length(pix/uRes - 0.5)*0.9 + bayer4(pix)*0.35 + 0.12*hash21(floor(pix/6.0));
    if(uXfade*1.5 > th) c = sceneCol(uSceneB, uProcB, uGradeB, uTintB, uMoteB, pix);
    else if(uXfade*1.5 > th - 0.03) c = vec3(1.0);
  }
  vec4 p = texelFetch(uProps, ivec2(pix), 0);
  c = mix(c, p.rgb, p.a);
  oCol = vec4(c, 1.0);
}`;

// ---------- 粒子（水珠、星闪） ----------
export const VS_PART = `#version 300 es
in vec2 aPos; in vec4 aData; // size, kind + 配方行*4, lutU, lifeFrac
uniform vec2 uRes; uniform vec3 uCam;
out vec4 vData;
void main(){
  vec2 px = floor((aPos - uCam.xy)*uCam.z + uRes*0.5);
  float size = aData.x;
  vec2 c = px + (mod(size, 2.0) > 0.5 ? vec2(0.5) : vec2(0.0));
  gl_Position = vec4(c/uRes*2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = size;
  vData = aData;
}`;

export const FS_PART = `#version 300 es
precision highp float;
in vec4 vData;
uniform sampler2D uLUT; uniform float uNRec;
layout(location=0) out vec4 oCol;
void main(){
  float size = vData.x, life = vData.w;
  float row = floor(vData.y/4.0 + 0.01); float kind = vData.y - row*4.0;
  vec3 tint = texture(uLUT, vec2(vData.z, (row + 0.5)/uNRec)).rgb;
  if(kind < 0.5){
    oCol = vec4(mix(tint, vec3(1.0), 0.35 + 0.4*life), 1.0);
  } else {
    vec2 pc = floor(gl_PointCoord*size);
    float c = (size - 1.0)*0.5;
    vec2 d = abs(pc - c);
    float k = 1.0 - abs(life*2.0 - 1.0);            // 先伸后缩
    float arm = floor(c*k + 0.5);
    bool on = (d.x < 0.5 && d.y <= arm) || (d.y < 0.5 && d.x <= arm);
    if(!on) discard;
    float tip = step(arm - 0.5, d.x + d.y)*step(1.5, arm);
    oCol = vec4(mix(vec3(1.0), tint, tip*0.8), 1.0);
  }
}`;

// ---------- 后处理：像素描边 + 调色量化 ----------
export const FS_POST = `#version 300 es
precision highp float;
uniform sampler2D uColTex; uniform sampler2D uAuxTex;
uniform float uLevels;
out vec4 oCol;
float bayer4(vec2 p){
  ivec2 i = ivec2(mod(floor(p), 4.0));
  const float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[i.x + i.y*4] + 0.5) / 16.0;
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 sz = textureSize(uColTex, 0);
  vec3 c = texelFetch(uColTex, p, 0).rgb;
  vec2 ax = texelFetch(uAuxTex, p, 0).rg;
  float id = floor(ax.r*255.0 + 0.5);
  const ivec2 o[4] = ivec2[4](ivec2(1,0), ivec2(-1,0), ivec2(0,1), ivec2(0,-1));
  bool edge = false; bool inner = false;
  for(int k=0;k<4;k++){
    ivec2 qn = clamp(p + o[k], ivec2(0), sz-1);
    float nid = floor(texelFetch(uAuxTex, qn, 0).r*255.0 + 0.5);
    if(id > 0.5 && id < 254.5){
      if(nid < 0.5 || nid > 254.5) edge = true;
      else if(nid < id - 0.5) inner = true;
    }
  }
  if(id > 0.5){
    // 泡泡轮廓：一圈带自身虹彩的亮边（暗背景上用亮描边，等价于像素宝石的黑描边）
    float bgL = texelFetch(uAuxTex, p, 0).b;
    vec3 lightRim = min(c*1.25 + vec3(0.30), vec3(1.0));
    if(edge) c = lightRim;
    else if(inner) c = min(c*1.15 + vec3(0.22), vec3(1.0));
    else {
      // 亮背景上，在亮边内侧再压一圈略深的同色线，轮廓才立得住
      bool edge2 = false;
      for(int k=0;k<4;k++){
        ivec2 q2 = clamp(p + o[k]*2, ivec2(0), sz-1);
        float n2 = floor(texelFetch(uAuxTex, q2, 0).r*255.0 + 0.5);
        if(n2 < 0.5 || n2 > 254.5) edge2 = true;
      }
      if(edge2) c = mix(c, c*c*0.9, smoothstep(0.35, 0.7, bgL)*0.75);
    }
  }
  c = floor(c*uLevels + 0.5)/uLevels;
  oCol = vec4(c, 1.0);
}`;
