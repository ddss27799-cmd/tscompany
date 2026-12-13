/* Динозаврик v6: раннер с паузой, птеродактилями, ночным режимом, прокачками и глобальным лидербордом */
const W=640,H=220,GY=180,STEP=1000/60;
const UP={
  jump:{name:'Прыжок',desc:'Прыжок выше на каждый уровень',base:50},
  speed:{name:'Медленный старт',desc:'Скорость в начале медленнее',base:50},
  shield:{name:'Щит',desc:'+1 жизнь за уровень',base:80},
};
const costOf=(k,L)=>UP[k].base*(L+1);
const D={me:null,lv:{jump:0,speed:0,shield:0},best:0,board:[]};
const S={started:false,paused:false,fresh:true,dpr:1,acc:0,last:0,raf:null};
const inp={duck:false};

/* ---------- состояние забега ---------- */
function freshRun(){
  const r={t:0,score:0,y:GY,vy:0,ducking:false,obs:[],
    clouds:[{x:430,y:40},{x:210,y:68},{x:600,y:28}],ground:[],
    lives:1+D.lv.shield,inv:0,alive:false,speed:6-D.lv.speed*0.5};
  for(let i=0;i<14;i++)r.ground.push({x:Math.random()*W,y:GY+8+Math.random()*12});
  return r;
}
let g=freshRun();
function newRun(){g=freshRun();g.alive=true;S.fresh=false;S.started=false;S.paused=false}

/* ---------- данные ---------- */
async function loadAll(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session)return false;
  D.me=(await sb.from('profiles').select('id,username,coins').eq('id',session.user.id).maybeSingle()).data;
  if(!D.me)return false;
  const rows=(await val(sb.from('dino_upgrades').select('upgrade_key,level').eq('user_id',D.me.id)))||[];
  D.lv={jump:0,speed:0,shield:0};rows.forEach(r=>D.lv[r.upgrade_key]=r.level);
  D.board=await withRoles((await val(sb.rpc('get_dino_leaderboard',{p_limit:20})))||[],'player');
  const mine=D.board.find(r=>r.player===D.me.username);
  D.best=mine?mine.best:0;
  return true;
}

/* ---------- разметка ---------- */
function hudText(){return`${D.me.coins} монет · рекорд ${D.best}`}
function boardHTML(){
  return D.board.map((r,i)=>`<div class="adm-row ${r.is_creator?'is-creator':''}" style="${r.player===D.me.username?'color:#b59cff':''}"><div style="width:26px;color:var(--mut)">${i+1}</div><div class="meta"><div class="nm">@${esc(r.player)}${lbTag(r)}</div></div><b>${r.best}</b></div>`).join('')
    ||'<div class="hint">Пока нет результатов. Будьте первым!</div>';
}
function shopHTML(){
  return Object.keys(UP).map(k=>{
    const L=D.lv[k],c=costOf(k,L);
    const act=L>=3?'<span class="sub">макс.</span>':`<button class="sm-b" data-a="buy" data-k="${k}" ${D.me.coins<c?'disabled':''}>${c} ${COIN_IMG}</button>`;
    return`<div class="adm-row"><div class="meta"><div class="nm">${UP[k].name} · ${L}/3</div><div class="sub">${UP[k].desc}</div></div>${act}</div>`;
  }).join('');
}
function pageHTML(){
  return`<div class="page-wrap"><header class="topbar"><a class="ib" href="games.html" title="Игры">‹</a><div class="brand">${qBrand('dino')}Динозаврик</div><div class="sp"></div><span class="sub" id="hud">${hudText()}</span></header>
  <div class="page">
    <div class="game-box">
      <canvas id="game" width="${W}" height="${H}" aria-label="Игра: прыгайте через кактусы и пригибайтесь от птеродактилей"></canvas>
      <div class="game-over" id="over" hidden><div><h3 style="margin:0 0 6px">Игра окончена</h3><p class="sub" id="overtxt" style="margin:0 0 12px"></p><button class="btn" style="max-width:220px;margin:0 auto" data-a="again">Ещё раз</button></div></div>
    </div>
    <div class="ctrl"><button class="duck" id="duck">⬇ Пригнуться (зажмите)</button><button class="duck" data-a="pause">${S.paused?'▶ Продолжить':'⏸ Пауза'}</button></div>
    <p class="hint" style="padding:8px 0 0">Пробел, ↑ или тап по полю — прыжок. ↓ — пригнуться. P или Esc — пауза.</p>
    <div class="sec-t">Прокачки</div>${shopHTML()}
    <div class="sec-t">Лидерборд заморожен</div><p class="hint">Лидерборд динозаврика временно отключён. Призы за очки работают как раньше.</p><div id="board">${boardHTML()}</div>
  </div></div>`;
}
function loginPage(){
  $('#app').innerHTML=loginGateHTML('dino','Динозаврик','Войдите, чтобы играть и попадать в лидерборд.');
}
function renderPage(){
  if(S.fresh)g=freshRun();
  $('#app').innerHTML=pageHTML();
  bindCanvas();
  render();
}
function updateHud(){const h=$('#hud');if(h&&D.me)h.textContent=hudText()}
function refreshBoard(){const b=$('#board');if(b)b.innerHTML=boardHTML()}

/* ---------- холст ---------- */
function bindCanvas(){
  const c=$('#game');
  S.dpr=Math.min(2,window.devicePixelRatio||1);
  c.width=W*S.dpr;c.height=H*S.dpr;
  c.addEventListener('pointerdown',e=>{e.preventDefault();action()});
  const d=$('#duck');
  d.addEventListener('pointerdown',e=>{inp.duck=true;d.setPointerCapture?.(e.pointerId)});
  ['pointerup','pointercancel','pointerleave'].forEach(ev=>d.addEventListener(ev,()=>inp.duck=false));
}
function rr(x,px,py,w,h,r){
  x.beginPath();x.moveTo(px+r,py);x.arcTo(px+w,py,px+w,py+h,r);x.arcTo(px+w,py+h,px,py+h,r);
  x.arcTo(px,py+h,px,py,r);x.arcTo(px,py,px+w,py,r);x.closePath();
}
function palette(night){
  if(night)return{bg:'#0f0e26',fg:'#e6e1ff',dino:'#b59cff',leg:'#8f7bff',cactus:'#7ef0b8',bird:'#ff8fc0',cloud:'#2a2952',dim:'#0f0e2699'};
  const cs=getComputedStyle(document.documentElement);
  const v=n=>cs.getPropertyValue(n).trim();
  return{bg:v('--card')||'#fff',fg:v('--tx')||'#222',dino:'#7b61ff',leg:'#5b43d9',cactus:'#3fbf7f',bird:'#ff5fa2',cloud:'#c9c6e6',dim:'#ffffff66'};
}
function drawCactus(x,o,P){
  x.fillStyle=P.cactus;
  for(let i=0;i<o.n;i++){
    const cx=o.x+i*(o.cw+6),y=o.y,h=o.h;
    rr(x,cx,y,o.cw,h,5);x.fill();
    if(h>40){rr(x,cx-5,y+h*0.32,6,h*0.26,3);x.fill();rr(x,cx+o.cw-1,y+h*0.42,6,h*0.22,3);x.fill()}
  }
}
function drawBird(x,o,P){
  x.fillStyle=P.bird;
  const up=Math.floor(g.t/9)%2===0,cy=o.y+o.h/2,cx=o.x+20;
  x.beginPath();x.ellipse(cx,cy,13,6,0,0,Math.PI*2);x.fill();
  x.beginPath();
  if(up){x.moveTo(cx-4,cy-2);x.lineTo(cx-2,cy-o.h/2-8);x.lineTo(cx+6,cy-2)}
  else{x.moveTo(cx-4,cy+2);x.lineTo(cx-2,cy+o.h/2+6);x.lineTo(cx+6,cy+2)}
  x.fill();
  x.beginPath();x.moveTo(cx-12,cy);x.lineTo(cx-22,cy-4);x.lineTo(cx-22,cy+4);x.fill();
}
function drawDino(x,P){
  if(g.inv>0&&Math.floor(g.inv/5)%2===0)return;   // мигание после удара
  const dh=g.ducking?26:44,top=g.y-dh,run=Math.floor(g.t/7)%2,onGround=g.y>=GY;
  x.fillStyle=P.dino;
  if(g.ducking){
    rr(x,50,top+6,46,20,9);x.fill();
    rr(x,84,top,16,14,6);x.fill();
    x.fillStyle=P.leg;x.fillRect(64+(run?2:0),GY-4,8,4);
  }else{
    x.beginPath();x.moveTo(52,top+24);x.lineTo(36,top+18);x.lineTo(40,top+28);x.lineTo(52,top+36);x.fill();
    rr(x,48,top+14,30,30,11);x.fill();
    rr(x,56,top,28,22,9);x.fill();
    x.fillStyle=P.leg;
    const a=onGround&&run?3:0,b=onGround&&!run?3:0;
    x.fillRect(56,GY-7+a,8,7-a);
    x.fillRect(68,GY-7+b,8,7-b);
  }
  const ey=g.ducking?top+5:top+7,ex=g.ducking?92:78;
  x.fillStyle='#fff';x.beginPath();x.arc(ex,ey,2.8,0,Math.PI*2);x.fill();
  x.fillStyle='#0d0c1d';x.beginPath();x.arc(ex+0.8,ey,1.5,0,Math.PI*2);x.fill();
}
function render(){
  const c=$('#game');if(!c)return;
  const x=c.getContext('2d');
  x.setTransform(S.dpr,0,0,S.dpr,0,0);
  x.clearRect(0,0,W,H);
  const night=Math.floor(g.score/700)%2===1,P=palette(night);
  x.fillStyle=P.bg;rr(x,0,0,W,H,16);x.fill();
  x.fillStyle=P.cloud;
  g.clouds.forEach(cl=>{x.beginPath();x.arc(cl.x,cl.y,9,0,Math.PI*2);x.arc(cl.x+12,cl.y-5,12,0,Math.PI*2);x.arc(cl.x+25,cl.y,9,0,Math.PI*2);x.fill()});
  x.fillStyle=P.fg;x.fillRect(0,GY+4,W,2);
  x.globalAlpha=.4;g.ground.forEach(d=>x.fillRect(d.x,d.y,10,2));x.globalAlpha=1;
  g.obs.forEach(o=>o.type==='cactus'?drawCactus(x,o,P):drawBird(x,o,P));
  drawDino(x,P);
  x.fillStyle=P.fg;x.font='bold 16px system-ui, sans-serif';
  x.textAlign='right';x.fillText(`HI ${String(Math.max(D.best,g.score)).padStart(5,'0')}  ${String(g.score).padStart(5,'0')}`,W-16,26);
  x.textAlign='left';x.fillText('❤'.repeat(Math.max(0,g.lives)),16,26);
  if(S.fresh||S.paused){
    x.fillStyle=P.dim;x.fillRect(0,0,W,H);
    x.fillStyle=P.fg;x.textAlign='center';x.font='18px system-ui, sans-serif';
    x.fillText(S.fresh?'Нажмите пробел или тапните, чтобы начать':'Пауза · P — продолжить',W/2,H/2);
    x.textAlign='left';
  }
}

/* ---------- игровой цикл ---------- */
const dinoBox=()=>{const dh=g.ducking?26:44;return{x:g.ducking?56:58,y:g.y-dh+6,w:g.ducking?36:22,h:dh-8}};
const obsBox=o=>o.type==='cactus'?{x:o.x+3,y:o.y+2,w:o.w-6,h:o.h-2}:{x:o.x+6,y:o.y+4,w:o.w-12,h:o.h-8};
const hit=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;

function spawn(){
  if(g.score>180&&Math.random()<0.3){
    const high=Math.random()<0.5;   // высокий — пригнуться, низкий — прыгнуть
    g.obs.push({type:'bird',x:W+10,y:high?GY-46:GY-24,w:40,h:high?22:18});
  }else{
    const n=1+(g.score>120&&Math.random()<0.3?1:0)+(g.score>300&&Math.random()<0.15?1:0);
    const cw=14+Math.floor(Math.random()*6),h=36+Math.floor(Math.random()*16);
    g.obs.push({type:'cactus',x:W+10,y:GY-h,w:n*cw+(n-1)*6,h,n,cw});
  }
}
function tick(){
  g.t++;
  g.score=Math.floor(g.t/6);
  g.speed=Math.min(14,6-D.lv.speed*0.5+g.t/1400);
  g.vy+=0.6;g.y+=g.vy;
  if(g.y>GY){g.y=GY;g.vy=0}
  g.ducking=inp.duck&&g.y>=GY;
  if(g.inv>0)g.inv--;
  // расстояние между препятствиями растёт со скоростью, чтобы их всегда можно было пройти
  const last=g.obs[g.obs.length-1];
  if(!last||W-(last.x+last.w)>160+g.speed*24+Math.random()*120)spawn();
  g.obs.forEach(o=>o.x-=g.speed);
  g.obs=g.obs.filter(o=>o.x+o.w>-10);
  g.clouds.forEach(c=>{c.x-=g.speed*0.25;if(c.x<-60){c.x=W+30+Math.random()*120;c.y=18+Math.random()*70}});
  g.ground.forEach(d=>{d.x-=g.speed;if(d.x<-12)d.x=W+Math.random()*60});
  const box=dinoBox();
  for(const o of g.obs){
    if(!hit(box,obsBox(o)))continue;
    if(g.inv>0)continue;
    g.obs=g.obs.filter(x=>x!==o);
    g.lives--;g.inv=70;
    if(g.lives<=0){gameOver();return}
    break;
  }
}
function ensureLoop(){if(!S.raf)S.raf=requestAnimationFrame(frame)}
function frame(now){
  S.raf=null;
  if(!g.alive)return;
  if(!S.last)S.last=now;
  const el=Math.min(100,now-S.last);S.last=now;
  if(S.started&&!S.paused){
    S.acc+=el;
    while(S.acc>=STEP&&g.alive){tick();S.acc-=STEP}
  }
  render();
  if(g.alive)S.raf=requestAnimationFrame(frame);
}
function action(){
  const o=$('#over');if(o)o.hidden=true;
  if(!g.alive)newRun();
  if(!S.started){S.started=true;S.paused=false;S.last=0;S.acc=0}
  if(S.paused)return;
  if(g.y>=GY)g.vy=-(11+D.lv.jump*0.8);
  ensureLoop();
}
function togglePause(){
  if(!S.started||!g.alive)return;
  S.paused=!S.paused;S.last=0;
  const b=document.querySelector('[data-a="pause"]');if(b)b.textContent=S.paused?'▶ Продолжить':'⏸ Пауза';
  ensureLoop();render();
}
async function gameOver(){
  g.alive=false;S.started=false;S.paused=false;
  render();
  const o=$('#over');if(o)o.hidden=false;
  const t=$('#overtxt');if(t)t.textContent=`Счёт: ${g.score}`;
  if(g.score<=0)return;
  try{
    const{data,error}=await sb.rpc('submit_dino_score',{p_score:g.score});
    if(error)throw error;
    D.best=Math.max(D.best,data||0);
    D.board=await withRoles((await val(sb.rpc('get_dino_leaderboard',{p_limit:20})))||[],'player');
    if(t)t.textContent=`Счёт: ${g.score} · рекорд: ${D.best}`;
    updateHud();refreshBoard();
    const pr=await val(sb.rpc('dino_prize',{p_score:g.score}));
    if(pr&&pr.boxes)toast(`🎁 Призов: ${pr.boxes} · +${pr.coins} монет${pr.nfts?` · NFT: ${pr.nfts}`:''}`);
    else if(pr&&pr.limit)toast('Призы за сегодня уже получены (до 3 в день)');
  }catch(e){toast(ru(e))}
}

/* ---------- управление ---------- */
document.addEventListener('keydown',e=>{
  if(!$('#game'))return;
  if(e.code==='Space'||e.code==='ArrowUp'){e.preventDefault();if(!e.repeat)action()}
  else if(e.code==='ArrowDown'){e.preventDefault();inp.duck=true}
  else if(e.code==='KeyP'||e.code==='Escape'){togglePause()}
});
document.addEventListener('keyup',e=>{if(e.code==='ArrowDown')inp.duck=false});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&S.started&&!S.paused)togglePause()});
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  try{
    const a=el.dataset.a;
    if(a==='again')return action();
    if(a==='pause')return togglePause();
    if(a==='buy'){
      const{error}=await sb.rpc('buy_dino_upgrade',{p_key:el.dataset.k});
      if(error)throw error;
      toast('Улучшение куплено');
      await loadAll();renderPage();
    }
  }catch(err){toast(ru(err))}
});

async function init(){
  if(!(await loadAll())){loginPage();return}
  renderPage();
}
init().catch(e=>toast(ru(e)));
