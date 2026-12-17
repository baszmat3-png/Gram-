'use strict';
// Isometric kitchen + dining-room scene for the login screen.
(() => {
  let svg = null;
const SC=14,C30=Math.cos(Math.PI/6),ox=520,oy=90;
const P=(x,y,z)=>[ox+(x-y)*C30*SC,oy+(x+y)*.5*SC-z*SC];
const pt=a=>a.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ');
function shade(hex,f){const n=parseInt(hex.slice(1),16);return'#'+[n>>16&255,n>>8&255,n&255].map(c=>Math.min(255,Math.round(c*f)).toString(16).padStart(2,'0')).join('')}
let items=[];
function box(x,y,z,w,d,h,c,o={}){
  const top=shade(c,1.08),l=shade(c,.86),r=shade(c,.72);
  const s=`<polygon points="${pt([P(x,y+d,z),P(x+w,y+d,z),P(x+w,y+d,z+h),P(x,y+d,z+h)])}" fill="${l}"/><polygon points="${pt([P(x+w,y,z),P(x+w,y+d,z),P(x+w,y+d,z+h),P(x+w,y,z+h)])}" fill="${r}"/><polygon points="${pt([P(x,y,z+h),P(x+w,y,z+h),P(x+w,y+d,z+h),P(x,y+d,z+h)])}" fill="${top}"/>`;
  items.push([x+y+z*.01+(o.bias||0)+(w+d)*.25,s]);
}
function floor(x,y,w,d,c,id){return `<polygon points="${pt([P(x,y,0),P(x+w,y,0),P(x+w,y+d,0),P(x,y+d,0)])}" fill="${c}"/>`}
function tiles(x,y,w,d){let s='';for(let i=0;i<=w;i+=2)s+=`<line x1="${P(x+i,y,0)[0]}" y1="${P(x+i,y,0)[1]}" x2="${P(x+i,y+d,0)[0]}" y2="${P(x+i,y+d,0)[1]}"/>`;for(let j=0;j<=d;j+=2)s+=`<line x1="${P(x,y+j,0)[0]}" y1="${P(x,y+j,0)[1]}" x2="${P(x+w,y+j,0)[0]}" y2="${P(x+w,y+j,0)[1]}"/>`;return `<g stroke="#2c313c" stroke-width=".7">${s}</g>`}
let walkers=[],raf=0,tick=0;
function buildScene(){
  items=[];let bg='';
  // street + buildings
  bg+=`<rect width="1200" height="560" fill="#0b0d12"/>`;
  for(let i=0;i<5;i++){const a=[P(-6+i*13,-26,0),P(4+i*13,-26,0),P(4+i*13,-26,9),P(-6+i*13,-26,9)];bg+=`<polygon points="${pt(a)}" fill="#1a2238"/><polygon points="${pt([P(-6+i*13,-26,9),P(4+i*13,-26,9),P(4+i*13,-16,9),P(-6+i*13,-16,9)])}" fill="#232d4a"/>`;for(let k=0;k<3;k++){const q=P(-4+i*13+k*3,-26,4.5);bg+=`<rect x="${q[0]}" y="${q[1]}" width="9" height="14" fill="${(i+k)%3?'#27304b':'#e0a93a'}" opacity=".85"/>`}}
  bg+=floor(-8,-9,66,8,'#10141d')+floor(-8,-9,66,1,'#1a1f2b');
  bg+=floor(0,0,30,22,'#3a3f4a')+tiles(0,0,30,22)+floor(30,0,24,22,'#8a5a36');
  for(let i=0;i<24;i+=2)bg+=`<line x1="${P(30+i,0,0)[0]}" y1="${P(30+i,0,0)[1]}" x2="${P(30+i,22,0)[0]}" y2="${P(30+i,22,0)[1]}" stroke="#6b4527" stroke-width=".6"/>`;
  bg+=floor(0,0,8,22,'#22262f');
  // delivery truck + hazard stripes
  box(-9,12,0,7,5,3,'#f2f3f5');box(-9,16,.6,7,.2,.4,'#2f5de0');box(-3,13,0,2.4,3,2,'#dde0e6');
  bg+=floor(0,13,3,5,'#4a4a30');
  // walls
  box(0,-.5,0,54,.5,3.2,'#f4f2ee');box(-.5,0,0,.5,22,3.2,'#f4f2ee');box(0,22,0,12,.4,1.2,'#f4f2ee');box(14,22,0,10,.4,1.2,'#f4f2ee');box(54,0,0,.5,22,3.2,'#f4f2ee');
  box(30,0,0,.4,9,3.2,'#f4f2ee');box(30,13,0,.4,9,3.2,'#f4f2ee');
  // store room shelves + crates
  const cc=['#c53030','#2563eb','#6b8e23','#c9b57a','#e5e7eb','#111827'];
  for(let r=0;r<4;r++){box(1,1+r*5,0,7,1.4,.3,'#9aa0aa');for(let s=0;s<3;s++){box(1,1+r*5,1+s*.9,7,1.4,.2,'#c5c9d1');for(let k=0;k<3;k++)box(1.4+k*2.2,1.2+r*5,1.2+s*.9,1.7,1,.7,cc[(r*3+s+k)%6])}}
  box(10,4,0,3,4,3,'#c9ccd3');box(10,10,0,3,4,3,'#c9ccd3');
  // cold stores & ovens along back wall
  box(14,.4,0,2.6,2.2,4,'#b8bcc4');box(17,.4,0,3.4,2.6,5.2,'#9fa4ad');box(17.6,2.9,2,2.2,.2,2,'#5a2d17');
  for(let i=0;i<5;i++)box(21+i*1.8,.4,0,1.7,2.4,2,'#c9ccd3');
  box(21,.4,3.4,9,2.6,.8,'#8c919b');
  // prep islands
  box(13,9,0,6,2.4,2,'#c5c9d1');box(13,14,0,6,2.4,2,'#c5c9d1');box(22,8,0,5,4,2,'#b9bdc6');box(22,15,0,6,3,2,'#b9bdc6');
  box(25,19,0,4,2.6,4,'#aab0b9');box(14,19,0,3,2.6,3.2,'#aab0b9');box(20,19,0,3,2.6,3.2,'#aab0b9');
  // dining tables & chairs
  for(let r=0;r<4;r++)for(let c=0;c<4;c++){const x=32+c*5.2,y=2+r*5;box(x,y,0,3,1.6,1.6,'#d7b47c');box(x-.3,y-.9,0,.9,.9,1,'#2c3550');box(x+2.4,y+1.6,0,.9,.9,1,'#e9e6df');box(x+.5,y+1.6,0,.9,.9,1,'#2c3550')}
  items.sort((a,b)=>a[0]-b[0]);
  svg.innerHTML=`<g id="vp"><g>${bg}${items.map(i=>i[1]).join('')}</g><g id="wk"></g></g>`;
  const path=[[4,3],[4,20],[9,20],[9,3]],lanes=[[[12,6],[28,6],[28,18],[12,18]],[[34,1],[34,21],[52,21],[52,1]],[[10,8],[10,16],[20,16],[20,8]]];
  walkers=[];const cols=['#f8f8f8','#f8f8f8','#6fa0d8','#f8f8f8','#3a6ea5','#f4e9d3'];
  for(let i=0;i<16;i++){const L=i<4?[[3,2],[3,20],[8,20],[8,2]]:lanes[i%3];walkers.push({L,s:Math.random()*4,v:.01+Math.random()*.012,c:cols[i%6]})}
}
function walkerPos(w){const n=w.L.length,s=((w.s%n)+n)%n,i=Math.floor(s),f=s-i,a=w.L[i],b=w.L[(i+1)%n];return[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}
function drawWalkers(){
  const g=svg.querySelector('#wk');if(!g)return;
  g.innerHTML=walkers.map(w=>{const[x,y]=walkerPos(w),p=P(x,y,0);return`<g transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})"><ellipse cy="1" rx="5" ry="2.2" fill="#00000055"/><rect x="-4" y="-17" width="8" height="12" rx="3" fill="${w.c}"/><circle cy="-21" r="4.6" fill="#d8a47a"/><rect x="-4.6" y="-27" width="9.2" height="5" rx="2.4" fill="${w.c==='#f8f8f8'?'#fff':'#1f2a44'}"/></g>`}).join('');
}
function loop(){tick++;walkers.forEach(w=>w.s+=w.v*.6);drawWalkers();raf=requestAnimationFrame(loop)}
let view={x:0,y:0,k:1},drag=null;
function applyView(){svg.querySelector('#vp').setAttribute('transform',`translate(${view.x},${view.y}) scale(${view.k})`)}
function startScene(){
  if(!svg.querySelector('#vp'))buildScene();
  applyView();drawWalkers();cancelAnimationFrame(raf);
  if(!matchMedia('(prefers-reduced-motion:reduce)').matches)raf=requestAnimationFrame(loop);
}
function stopScene(){cancelAnimationFrame(raf)}

  function attach(el) {
    svg = el; items = []; view = { x: 0, y: 0, k: 1 }; drag = null; buildScene(); applyView(); drawWalkers(); cancelAnimationFrame(raf);
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) raf = requestAnimationFrame(loop);
    const sv = el;
    sv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; sv.setPointerCapture(e.pointerId); sv.style.cursor = 'grabbing'; });
    sv.addEventListener('pointermove', (e) => { if (!drag) return; const r = sv.getBoundingClientRect(), k = 1200 / r.width; view.x = drag.vx + (e.clientX - drag.x) * k; view.y = drag.vy + (e.clientY - drag.y) * k; applyView(); });
    sv.addEventListener('pointerup', () => { drag = null; sv.style.cursor = 'grab'; });
    sv.addEventListener('wheel', (e) => { e.preventDefault(); view.k = Math.min(2.5, Math.max(0.6, view.k * (e.deltaY < 0 ? 1.1 : 0.9))); applyView(); }, { passive: false });
  }
  window.GScene = { attach, stop: () => cancelAnimationFrame(raf) };
})();
