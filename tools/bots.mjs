import { Athlete } from '../src/physics/athlete.js';
import { buildCourse } from '../src/game/events.js';
import { DT } from '../src/physics/constants.js';
// bot humano de ritmo: alterna piernas con periodo p (s por paso) y mantiene pulsado h (fracción)
function run(name, policy, id='s100') {
  const c = buildCourse(id); const a = new Athlete(c, 0); a.go();
  const st = { falls:0, knees:0 };
  let t=0;
  for (; t < 30/DT; t++) {
    const ev = a.step(policy(t*DT, a));
    for (const e of ev) { if (e==='fall') st.falls++; if (e==='knees') st.knees++; }
    if (a.chestX >= c.finishX) break;
  }
  console.log(name.padEnd(28), a.chestX>=c.finishX ? a.time.toFixed(2)+'s' : 'no llega x='+a.x.toFixed(1), JSON.stringify(st), 'vmax?', a.vx.toFixed(1));
}
for (const p of [0.12,0.16,0.2,0.24,0.28,0.34,0.42]) for (const h of [0.5,0.8]) {
  run(`ritmo p=${p} h=${h}`, (t)=>{ const k=Math.floor(t/p); const ph=(t/p)%1; return {left:k%2===0&&ph<h,right:k%2===1&&ph<h,lean:false}; });
}
run('mantener ambas', ()=>({left:true,right:true}));
run('nada (tras salir)', (t)=>({left:t<0.1,right:false}));
run('solo izquierda', (t)=>({left:(t%0.3)<0.15,right:false}));
let r=1; const rnd=()=>{r=(r*16807)%2147483647;return r/2147483647;};
let ks=[false,false]; run('aleatorio', ()=>{ if(rnd()<0.08) ks[0]=!ks[0]; if(rnd()<0.08) ks[1]=!ks[1]; return {left:ks[0],right:ks[1]}; });
run('ambas a la vez ritmo', (t)=>{const ph=(t/0.25)%1; return {left:ph<0.5,right:ph<0.5};});
