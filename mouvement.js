/* Mouvement d'après le skill « apple-design » d'Emil Kowalski :
   ressorts interruptibles, suivi 1:1 du doigt, élan conservé au lâcher, résistance au bord. */
{
const calm=matchMedia('(prefers-reduced-motion:reduce)');
/* Ressort : damping = 1 sans rebond ; response = rapidité, en secondes. Repart toujours de la valeur et de la vitesse en cours. */
class Spring{
  constructor(draw,x=0){this.draw=draw;this.x=this.target=x;this.v=0;this.raf=0}
  jump(x){this.stop();this.x=this.target=x;this.v=0;this.draw(x)}
  stop(){cancelAnimationFrame(this.raf);this.raf=0}
  get moving(){return!!this.raf}
  to(target,{damping=1,response=.4,velocity,rest}={}){
    this.target=target;this.rest=rest;if(velocity!==undefined)this.v=velocity;
    if(calm.matches||document.hidden){this.jump(target);rest?.();return}
    const k=(2*Math.PI/response)**2,c=4*Math.PI*damping/response;let t0=0;
    this.stop();
    const step=t=>{
      let dt=Math.min(.064,t0?(t-t0)/1000:1/60);t0=t;
      for(;dt>0;dt-=.004){const h=Math.min(.004,dt);this.v+=(-k*(this.x-this.target)-c*this.v)*h;this.x+=this.v*h}
      if(Math.abs(this.x-this.target)<.3*(this.unit||1)&&Math.abs(this.v)<8*(this.unit||1)){this.raf=0;this.x=this.target;this.v=0;this.draw(this.x);this.rest?.();return}
      this.draw(this.x);this.raf=requestAnimationFrame(step);
    };
    this.raf=requestAnimationFrame(step);
  }
}
const project=(v,d=.99)=>v/1000*d/(1-d);
const rubber=(o,dim,c=.55)=>o*dim*c/(dim+c*Math.abs(o));
const nearest=(x,l)=>l.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a);
/* Glisser : seuil de 8 px, puis suivi exact ; rend la vitesse des 80 dernières millisecondes. */
function drag(el,{axis,start,move,end,tap}){
  el.addEventListener('pointerdown',e=>{
    if(e.button||(e.target.closest('input,textarea')&&!el.matches('fieldset')))return;
    const ax=axis(),pos=v=>ax==='x'?v.clientX:v.clientY,p0=pos(e);let on=false,base=0,hist=[[e.timeStamp,p0]];start?.();
    const mv=v=>{if(v.pointerId!==e.pointerId)return;const p=pos(v);
      if(!on){if(Math.abs(p-p0)<8)return;on=true;base=p;el.setPointerCapture(e.pointerId)}
      hist.push([v.timeStamp,p]);hist=hist.filter(h=>v.timeStamp-h[0]<80);move(p-base)};
    const up=v=>{if(v.pointerId!==e.pointerId)return;removeEventListener('pointermove',mv);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
      if(!on){tap?.();return}
      const a=hist[0],b=hist.at(-1),vel=b[0]>a[0]&&v.timeStamp-b[0]<60?(b[1]-a[1])/(b[0]-a[0])*1000:0;
      const no=c=>{c.preventDefault();c.stopPropagation()};el.addEventListener('click',no,{capture:true,once:true});setTimeout(()=>el.removeEventListener('click',no,true),50);
      end(vel)};
    addEventListener('pointermove',mv);addEventListener('pointerup',up);addEventListener('pointercancel',up);
  });
}
/* Panneau : 0 = ouvert, « loin » = hors de l'écran. Il sort par où il est entré, et on peut le lancer pour le fermer. */
class Panel{
  constructor(el,grip,{axis,sign=1,stops=()=>[0],onThrow,onDraw}){
    Object.assign(this,{el,axis,sign,stops,onDraw});this.isOpen=false;
    this.s=new Spring(x=>this.draw(x));let from=0;
    drag(grip,{axis,
      start:()=>{if(this.s.moving)this.s.stop();from=this.s.x},
      move:d=>{let x=from+d*this.sgn();if(x<0)x=rubber(x,this.far());this.s.x=x;this.s.v=0;this.draw(x)},
      end:v=>{v*=this.sgn();const far=this.far(),to=nearest(this.s.x+project(v,.998),[...stops(),far]);
        if(to===far)onThrow(v);else this.s.to(to,{velocity:v,damping:.8,response:.3})},
      tap:()=>{if(this.s.x!==this.s.target)this.s.to(this.s.target,{rest:this.s.rest})}});
  }
  sgn(){return this.axis()==='x'?this.sign:1}
  far(){return(this.axis()==='x'?this.el.offsetWidth:this.el.offsetHeight)+24}
  draw(x){const p=x*this.sgn();this.el.style.transform=this.axis()==='x'?`translate3d(${p}px,0,0)`:`translate3d(0,${p}px,0)`;this.onDraw?.(Math.max(0,Math.min(1,1-x/this.far())))}
  open(now){const el=this.el;if(this.isOpen&&!now)return;
    if(el.style.visibility==='hidden'||!this.ready){el.style.visibility='';if(!now)this.s.jump(this.far())}
    this.ready=this.isOpen=true;const to=this.stops().at(-1);now?this.s.jump(to):this.s.to(to,{response:.4})}
  close(now,velocity,rest){this.isOpen=false;this.ready=true;const end=()=>{if(!this.isOpen){this.el.style.visibility='hidden';rest?.()}};
    if(now){this.s.jump(this.far());end()}else this.s.to(this.far(),{velocity,response:.35,rest:end})}
}
/* Change la mise en page, puis fait glisser chaque élément depuis l'endroit où il se trouvait. */
let slide=null;
function flip(els,change){
  const at=els.map(e=>e.getBoundingClientRect().left+e.offsetWidth/2);slide?.stop();els.forEach(e=>e.style.transform='');
  change();const dx=els.map((e,i)=>at[i]-e.getBoundingClientRect().left-e.offsetWidth/2);
  if(!dx.some(d=>Math.abs(d)>1))return;
  slide=new Spring(k=>els.forEach((e,i)=>e.style.transform=k?`translate3d(${dx[i]*k}px,0,0)`:''),1);slide.unit=.003;slide.draw(1);slide.to(0,{response:.4});
}
window.Fluide={Spring,Panel,flip,drag,project,rubber,nearest,calm};
}
