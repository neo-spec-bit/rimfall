/* RIMFALL game code. Sections: audio, input, cars & physics, guns, 3D drawing, online (glue), main loop. */
const $=id=>document.getElementById(id),rnd=(a,b)=>a+Math.random()*(b-a),cl=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=a=>{while(a>Math.PI)a-=6.2832;while(a<-Math.PI)a+=6.2832;return a};
const cv=$('c'),ov=$('o'),ctx=ov.getContext('2d'),sk=document.createElement('canvas');sk.width=sk.height=1000;const skc=sk.getContext('2d');
let W,H,DPR,S,best=0;
const COARSE=matchMedia('(pointer:coarse)').matches,Q={dpr:COARSE?1.5:2,shadow:true,low:COARSE};
let muted=false,userMuted=false,cgMuted=false,mg;
const Pause={r:new Set(),any(){return this.r.size>0},set(k,on){const had=this.any();on?this.r.add(k):this.r.delete(k);if(had!==this.any())syncAudio();shield()}};
function shield(){const s=$('shield'),ad=Pause.r.has('ad'),us=Pause.r.has('user');s.hidden=!(ad||us);$('sht').textContent=ad?'Advertisement':'Paused. Press P or tap to resume.'}
var rd,cam,scene,fl3,rim3,sun,skTex,pg,pp,pc,bGeo,bm,rings3=[],meshes=new Map(),cratePool=[],pickPool=[],bulPool=[],fr3=0,camMode=0,ch=-1.57,fdt=.016,cpx=0,cpz=0;const PN=500;
function resize(){DPR=Math.min(devicePixelRatio||1,Q.dpr);W=cv.clientWidth;H=cv.clientHeight;ov.width=W*DPR;ov.height=H*DPR;if(rd){rd.setPixelRatio(DPR);rd.setSize(W,H,false);cam.aspect=W/H;cam.updateProjectionMatrix()}}
addEventListener('resize',resize);resize();
let ac;function snd(f,d,v,ty){try{if(ty==='sawtooth'){if(d>.4)boom();else crash((f-140)*3);return}actx();const t=ac.currentTime,o=ac.createOscillator(),g=ac.createGain();o.type=ty||'square';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(30,t+d);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g);g.connect(dst());o.start();o.stop(t+d)}catch(e){}}
const keys={left:0,right:0,up:0,down:0,boost:0,drift:0,fire:0},KM={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',Space:'boost',ShiftLeft:'drift',ShiftRight:'drift',KeyF:'fire',KeyJ:'fire'};
addEventListener('keydown',e=>{if(KM[e.code]&&e.target.tagName!=='INPUT'){keys[KM[e.code]]=1;e.preventDefault()}});
addEventListener('keyup',e=>{if(KM[e.code])keys[KM[e.code]]=0});
addEventListener('blur',()=>{for(const k in keys)keys[k]=0});
document.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('keydown',e=>{if(e.code==='KeyP'&&!e.repeat&&e.target.tagName!=='INPUT')togglePause()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const k in keys)keys[k]=0;if(mode==='solo'&&game.state==='play')Pause.set('vis',document.hidden)});
addEventListener('pointerdown',()=>{if(ac&&ac.state==='suspended'&&!muted&&!Pause.any())ac.resume()},{passive:true});
document.querySelectorAll('#touch b').forEach(b=>{const k=b.dataset.k,on=v=>e=>{e.preventDefault();keys[k]=v;b.classList.toggle('on',!!v)};b.addEventListener('pointerdown',on(1));['pointerup','pointercancel','pointerleave'].forEach(t=>b.addEventListener(t,on(0)))});
const TY={P:{r:16,m:1,hp:100,acc:300,turn:2.9,grip:5.5,col:'#f2c230',pow:1},R:{r:16,m:1,hp:60,acc:255,turn:2.6,grip:5,col:'#e4573d',pow:.8},S:{r:13,m:.7,hp:42,acc:300,turn:3.4,grip:4.5,col:'#e98ab0',pow:.7},H:{r:21,m:2.2,hp:120,acc:215,turn:2,grip:6,col:'#8266e0',pow:1.1}};
let player,enemies,parts,picks,game={state:'title'},R=400,Rgoal=400,shake=0,camx=0,camy=0;
let mode='solo',rem=[],rmap={},kos=0,eng;
const PAL=['#e4573d','#e98ab0','#8266e0','#6fb1e8','#ff9a3c','#7fd6a4','#e8e8e8','#4fd1c5'],hh=s=>{let h=0;for(const ch of String(s))h=(h*31+ch.charCodeAt(0))>>>0;return h},nf=v=>Number.isFinite(v)?cl(v,-3000,3000):0;
function rcol(a,r){if(r.dead)return;const dx=r.x-a.x,dy=r.y-a.y,d=Math.hypot(dx,dy),m=(a.r+r.r)*(a.sc+r.sc)/2;if(d>=m||d===0)return;
const nx=dx/d,ny=dy/d;a.x-=nx*(m-d)*.6;a.y-=ny*(m-d)*.6;const rv=(r.vx-a.vx)*nx+(r.vy-a.vy)*ny;if(rv>=0)return;
const j=-1.55*rv/(1/a.m+1/r.m);a.vx-=j*nx/a.m;a.vy-=j*ny/a.m;const c=-rv;if(c<70||a.hitT>0||a.inv>0)return;
const fa=Math.max(0,Math.cos(a.a)*nx+Math.sin(a.a)*ny),fb=Math.max(0,-(Math.cos(r.a)*nx+Math.sin(r.a)*ny));
a.w-=(Math.cos(a.a)*ny-Math.sin(a.a)*nx)*j*.012/a.m;a.hitT=.12;
burst(a.x+nx*a.r,a.y+ny*a.r,Math.min(18,c/25|0),'#ffd36b',260);shake=Math.min(14,shake+c/40);snd(140+c/3,.16,.12,'sawtooth')}
let bul=[],aimOn=false,aimA=0,ptr={x:0,y:0},runSeed=0;const gone=new Set();
function aimCalc(){if(!aimOn)return;if(camMode===3||!cam){aimA=Math.atan2((ptr.y-H/2)/S+camy-player.y,(ptr.x-W/2)/S+camx-player.x);return}const v=new THREE.Vector3((ptr.x/W)*2-1,-(ptr.y/H)*2+1,.5).unproject(cam),o=cam.position,dy=v.y-o.y;if(dy>=-1e-4){aimA=Math.atan2(v.z-o.z,v.x-o.x);return}const t=-o.y/dy;aimA=Math.atan2(o.z+(v.z-o.z)*t-player.y,o.x+(v.x-o.x)*t-player.x)}
function setCam(){camMode=(camMode+1)%4;Save.d.cam=camMode;Save.write();$('cb').textContent='View: '+['Chase','Cockpit','Arena','2D top-down'][camMode]}
function rng(s){let a=(Math.imul(s,-1640531535)+(mode==='online'?0:runSeed))>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function ammoItems(){if(mode==='online')return Net.crates;const sn=mode==='online'?Math.floor(Date.now()/5000):Math.floor(game.time/5)+1,L=[];for(let s=sn-5;s<=sn;s++){if(s<1||gone.has(s))continue;const r=rng(s);if(r()>.8)continue;const a=r()*6.283,d=Math.sqrt(r())*190;L.push({id:s,x:Math.cos(a)*d,y:Math.sin(a)*d,n:12+(r()*25|0),ty:(u=>u<.7?'A':u<.85?'P':'S')(r())})}return L}
function gun(c,dt,fire,list,isP){let t=null,bd=440;for(const q of list){if(q.dead||q===c)continue;const d=Math.hypot(q.x-c.x,q.y-c.y);if(d<bd){bd=d;t=q}}
let want=c.a;if(t){const lt=bd/720;want=Math.atan2(t.y+t.vy*lt-c.y-c.vy*lt,t.x+t.vx*lt-c.x-c.vx*lt)}
if(isP&&aimOn)want=aimA;c.ta+=wrap(want-c.ta)*Math.min(1,(isP?20:6)*dt);c.mf-=dt;c.fcd-=dt;
c.firing=!!(fire&&(!isP||c.ammo>0));if(!c.firing||c.fcd>0)return;c.fcd=isP?.11:.45;c.mf=.05;if(isP)c.ammo--;
const a=c.ta+rnd(-.03,.03);bul.push({x:c.x+Math.cos(a)*18,y:c.y+Math.sin(a)*18,vx:Math.cos(a)*720+c.vx*.5,vy:Math.sin(a)*720+c.vy*.5,l:.7,o:c,d:isP?(c.pw>0?7.5:3):c.pow*2.2,pw:isP&&c.pw>0,loc:!(isP&&mode==='online')});if(isP&&mode==='online')Net.fire(a);
shot(isP?1:cl(1-Math.hypot(c.x-player.x,c.y-player.y)/520,0,.6))}
function bullets(dt){for(const b of bul){b.x+=b.vx*dt;b.y+=b.vy*dt;b.l-=dt;if(!b.loc||b.l<=0)continue;const own=b.o===player,T=own?(mode==='online'?rem:enemies):(player.dead?[]:[player]);
for(const t of T){if(t.dead)continue;const r=t.r*t.sc+3,dx=t.x-b.x,dy=t.y-b.y;if(dx*dx+dy*dy<r*r){b.l=0;burst(b.x,b.y,3,'#ffd36b',150);if(own)tick();
if(!(t===player&&t.inv>0)){t.hp-=b.d;t.flash=.05;if(t===player)shake=Math.min(8,shake+.6)}break}}}
bul=bul.filter(b=>b.l>0)}
/* ===================== ONLINE MULTIPLAYER (game side) =====================
   The network protocol is in js/net.js and the rules are enforced by server/server.js.
   Here we only: show menus/lobby, send my car + shots, and draw what the server tells us. */
const PLDEF='The arena shrinks. Ram rivals into the pit before they do it to you.';
let inLobby=false,resDone=false,bonusAmmo=0,lbT=0;
const msg=t=>{$('om-msg').textContent=t||''};
function showMain(){inLobby=false;$('ov').hidden=false;$('ot').textContent='Rimfall';$('op').textContent=PLDEF;$('oh').hidden=false;$('mb').hidden=false;$('om').hidden=true;$('rv').hidden=true;$('rw').hidden=!CG.adsOK();$('go').textContent='Solo waves';msg('')}
function omPanel(sub){$('mb').hidden=true;$('rw').hidden=true;$('om').hidden=false;$('mc').hidden=sub!=='choose';$('jr').hidden=sub!=='join';$('rl').hidden=sub!=='room';$('oh').hidden=sub==='room'}
function begin(m){mode=m;rem=[];rmap={};reset();if(m==='online'){player.dead=true;kos=0}else if(bonusAmmo){player.ammo=bonusAmmo;bonusAmmo=0}
$('ov').hidden=true;$('hud').hidden=false;$('lb').hidden=m!=='online';startEngine();snd(300,.2,.08,'sine');if(m==='online')banner('Derby!')}
function boomAt(c,fell){burst(c.x,c.y,fell?8:28,c.col,320);burst(c.x,c.y,14,'#ffb347',200);shake=Math.min(16,shake+cl(8-Math.hypot(c.x-player.x,c.y-player.y)/80,1,8));snd(110,.5,.2,'sawtooth')}
async function adBreak(){if(Save.d.runs+Save.d.matches>0)await CG.midgame()}   // no ad before the very first game
async function goOnline(kind,code,noAd){
 if(CG.busy)return;
 if(!Net.configured()){msg('Online play is not set up in this build (no server address).');return}
 msg('Connecting...');
 try{if(!noAd)await adBreak();await Net.connect(sec=>msg('Waking up the game server... '+sec+' s. A free server can take up to a minute.'))}catch(e){msg('Could not reach the game server. Check your connection and try again.');return}
 if(Net.room){Net.leave();CG.leftRoom()}
 inLobby=true;
 if(kind==='quick')Net.quick();else if(kind==='create')Net.create();else Net.join(code);
}
function leaveOnline(text){try{Net.leave()}catch(e){}CG.leftRoom();game.state='title';mode='solo';rem=[];rmap={};if(eng)eng.g.gain.value=0;$('lb').hidden=true;$('hud').hidden=true;showMain();if(text)$('on').textContent=text}
function onRoom(r){
 CG.room(r.code,r.players.length<r.max);
 if(r.state==='play'){if(mode!=='online'||game.state!=='play'){resDone=false;begin('online');$('code').textContent='Room '+r.code}return}
 if(mode==='online'&&game.state==='play'){game.state='over';if(eng)eng.g.gain.value=0}
 if(r.state==='results'&&!resDone){resDone=true;const me=r.res&&r.res.find(x=>x.id===Net.id);if(me){Save.d.matches++;Save.d.kos+=me.k;Save.write();if(r.res[0].id===Net.id&&r.res[0].k>0)CG.happy()}}
 if(r.state!=='results')resDone=false;
 showLobby(r)}
function showLobby(r){
 game.state='title';$('hud').hidden=true;$('lb').hidden=true;$('ov').hidden=false;omPanel('room');msg('');
 const n=r.players.length,res=r.state==='results'&&r.res;
 $('ot').textContent=res?'Match over':(r.pub?'Public match':'Private room');
 $('hc').textContent='Code '+r.code;
 const rows=res?res.map((x,i)=>({t:(i+1)+'. '+x.name+(x.id===Net.id?' (you)':'')+'   '+x.k+' KO, '+x.d+' out',b:x.id===Net.id})):r.players.map(p=>({t:p.name+(p.id===Net.id?' (you)':'')+(p.id===r.host&&!r.pub?'  (host)':''),b:p.id===Net.id}));
 $('pl').replaceChildren(...rows.map(x=>{const d=document.createElement('div');d.textContent=x.t;if(x.b)d.style.fontWeight='700';return d}));
 let s;
 if(res)s='Next round is being prepared...';
 else if(r.pub)s=r.cd!=null?'Match starts in '+r.cd+' s':'Waiting for another player... ('+n+'/'+r.max+')';
 else if(r.host===Net.id)s=n<2?'Share the code or invite link. You need at least 2 players ('+n+'/'+r.max+').':'Everyone ready? Press Start match. ('+n+'/'+r.max+')';
 else s='Waiting for the host to start... ('+n+'/'+r.max+')';
 $('rs').textContent=s;$('hs').hidden=r.pub||r.host!==Net.id||r.state!=='lobby';$('hs').disabled=n<2;$('iv').hidden=r.state!=='lobby'}
function onSnap(){if(mode!=='online'||game.state!=='play')return;const me=Net.snap.get(Net.id);if(!me)return;kos=me.k;const p=player;
 if(me.dead&&!p.dead){boomAt(p);p.dead=true}
 if(!p.dead){p.hp=me.hp;p.ammo=me.ammo;p.pw=me.pw;if(me.inv>p.inv)p.inv=me.inv;p.max=100}}
function onEv(e){if(mode!=='online'||game.state!=='play')return;const me=Net.id;
 switch(e.e){
 case 'spawn':player=mk(e.x,e.y,e.a,'P');player.inv=e.inv;player.ta=e.a;break;
 case 'fire':{if(e.id===me)break;const o=rmap[e.id];bul.push({x:e.x,y:e.y,vx:e.vx,vy:e.vy,l:.7,o:o||{},d:0,pw:!!e.pw,loc:false});if(o){o.mf=.05;o.ta=e.a}shot(cl(1-Math.hypot(e.x-player.x,e.y-player.y)/520,0,.6));break}
 case 'hit':{const c=e.c||80;burst(e.x,e.y,e.ram?Math.min(18,c/25|0):3,'#ffd36b',e.ram?260:150);
  if(e.to===me){player.flash=.08;shake=Math.min(14,shake+(e.ram?c/40:e.d*.2));e.ram?crash(c):tick()}else{const t=rmap[e.to];if(t)t.flash=.06;if(e.ram)crash(c*.6)}
  if(e.by===me&&!e.ram)tick();break}
 case 'ko':{const v=e.to===me?player:rmap[e.to];if(v)boomAt(v,e.fell);if(e.to===me){player.dead=true;banner('Knocked out')}if(e.by===me){pop(e.x,e.y-24,'+1 KO','#efe9d8');snd(520,.2,.1,'sine')}break}
 case 'pick':if(e.by===me){pop(player.x,player.y-22,e.ty==='H'?'+'+e.n+' armor':'+'+e.n+' ammo'+(e.ty==='P'?', power shots':e.ty==='S'?', shield':''),'#ffe27a');noise(.05,2600,2,.12,'bandpass');thump(500,300,.08,.08)}break}}
function syncRemotes(dt){const seen=new Set(),now=performance.now();
 for(const s of Net.snap.values()){if(s.id===Net.id)continue;seen.add(s.id);let r=rmap[s.id];
  if(!r){const pl=Net.players.get(s.id)||{};r=rmap[s.id]=mk(s.x,s.y,s.a,'R');r.col=PAL[(pl.i||0)%PAL.length];r.m=1.2;r.nick=pl.name||'Driver';r.peer=s.id}
  const age=Math.min(.25,(now-s.rt)/1000),f=Math.min(1,14*dt);r.vx=s.vx;r.vy=s.vy;r.x+=(s.x+s.vx*age-r.x)*f;r.y+=(s.y+s.vy*age-r.y)*f;r.a+=wrap(s.a-r.a)*f;
  r.hp=s.hp;r.max=100;r.on=!!s.on;r.dead=!!s.dead;r.ta+=wrap(s.ta-r.ta)*f;r.inv=s.inv;r.mf-=dt;r.flash-=dt;r.sc=1-cl((Math.hypot(r.x,r.y)-R)/55,0,1)*.55}
 for(const k in rmap)if(!seen.has(k))delete rmap[k];rem=Object.values(rmap)}
function lbUpdate(){lbT-=.016;if(lbT>0)return;lbT=.4;const L=[...Net.snap.values()].sort((a,b)=>b.k-a.k).slice(0,8);
 $('lbl').replaceChildren(...L.map(s=>{const d=document.createElement('div'),pl=Net.players.get(s.id);if(s.id===Net.id)d.style.fontWeight='700';d.textContent=(s.id===Net.id?'You':(pl?pl.name:'Driver'))+'  '+s.k+' KO';return d}))}
async function revive(){if(CG.busy)return;const ok=await CG.rewarded();if(!ok){$('op').textContent='No ad is available right now. Try again in a moment.';return}
 /* reward is given ONLY here, after the ad finished */
 game.revived=true;game.state='play';game.endT=0;const p=player;p.dead=false;p.hp=p.max;p.inv=3;p.boost=100;if(Math.hypot(p.x,p.y)>R-30){p.x=0;p.y=0;p.vx=p.vy=0}
 $('ov').hidden=true;$('hud').hidden=false;banner('Back in!')}
async function ammoReward(){if(CG.busy)return;const ok=await CG.rewarded();if(!ok){$('on').textContent='No ad is available right now. Try again in a moment.';return}
 bonusAmmo=40;$('on').textContent='Reward earned: your next solo run starts with 40 ammo.';$('ra').hidden=true}
function setMuted(){muted=userMuted||cgMuted;syncAudio();document.querySelectorAll('.mtb').forEach(b=>b.textContent='Sound: '+(muted?'off':'on'))}
function togglePause(){if(game.state==='play'&&mode==='solo')Pause.set('user',!Pause.r.has('user'))}
async function boot(){
 await CG.init();CG.loading(true);
 CG.hooks={adStart(){Pause.set('ad',true)},adEnd(){Pause.set('ad',false)}};
 CG.onMute=m=>{cgMuted=m;setMuted()};cgMuted=CG.muted;
 Save.load();best=Save.d.best|0;userMuted=!!Save.d.muted;camMode=(Save.d.cam|0)%4;$('cb').textContent='View: '+['Chase','Cockpit','Arena','2D top-down'][camMode];setMuted();
 Net.name=(await CG.username())||'';
 $('rw').hidden=!CG.adsOK();
 if(!Net.configured()){$('gl').disabled=true;$('on').textContent='Online multiplayer is not available in this build yet (no server address set). Solo mode works.'}
 Net.wake();Net.on('room',onRoom);Net.on('snap',onSnap);Net.on('ev',onEv);Net.on('err',m=>{msg(m);if(!Net.room)inLobby=false});
 Net.on('close',()=>{if(inLobby||mode==='online')leaveOnline('Lost connection to the game server.')});
 CG.onJoinRoom(c=>{if(Net.room)leaveOnline();goOnline('join',c,true)});
 const inv=CG.inviteRoom();if(inv)goOnline('join',inv,true);else if(CG.instantMP)goOnline('create',null,true);
 try{await document.fonts.ready}catch(e){}
 CG.loading(false)}

let nb;function actx(){ac=ac||new(window.AudioContext||window.webkitAudioContext)();if(ac.state==='suspended'&&!muted&&!Pause.any())ac.resume();return ac}
function dst(){const a=actx();if(!mg){mg=a.createGain();mg.gain.value=muted?0:1;mg.connect(a.destination)}return mg}
function syncAudio(){if(!ac)return;if(mg)mg.gain.value=muted?0:1;const off=muted||Pause.any();if(off&&ac.state==='running')ac.suspend();else if(!off&&ac.state==='suspended')ac.resume()}
function noiseBuf(){if(nb)return nb;const n=ac.sampleRate*1.5,b=ac.createBuffer(1,n,ac.sampleRate),d=b.getChannelData(0);for(let i=0;i<n;i++)d[i]=Math.random()*2-1;return nb=b}
function noise(dur,f,q,vol,ty){try{const a=actx(),s=a.createBufferSource(),fl=a.createBiquadFilter(),g=a.createGain(),t=a.currentTime;s.buffer=noiseBuf();fl.type=ty||'bandpass';fl.frequency.value=f;fl.Q.value=q;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);s.connect(fl);fl.connect(g);g.connect(dst());s.start(t,Math.random()*.5);s.stop(t+dur)}catch(e){}}
function thump(f0,f1,d,v){try{const a=actx(),t=a.currentTime,k=a.createOscillator(),g=a.createGain();k.frequency.setValueAtTime(f0,t);k.frequency.exponentialRampToValueAtTime(f1,t+d);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+d+.03);k.connect(g);g.connect(dst());k.start(t);k.stop(t+d+.05)}catch(e){}}
function crash(c){const v=cl(c/320,.25,1);noise(.28,700,.7,.5*v,'lowpass');noise(.12,2600,1.2,.3*v,'bandpass');thump(130,40,.2,.5*v);
try{const a=actx(),t=a.currentTime;for(const f of[310,467]){const o=a.createOscillator(),g=a.createGain();o.type='square';o.frequency.value=f*(.9+Math.random()*.2);g.gain.setValueAtTime(.05*v,t);g.gain.exponentialRampToValueAtTime(.001,t+.25);o.connect(g);g.connect(dst());o.start(t);o.stop(t+.26)}}catch(e){}}
function boom(){noise(.9,300,.5,.7,'lowpass');noise(.5,1200,.8,.3,'bandpass');thump(90,25,.7,.7)}
function shot(v){noise(.07,2200,.9,.16*v,'bandpass');noise(.12,400,.6,.14*v,'lowpass')}
function tick(){noise(.04,3200,2,.1,'bandpass')}
function startEngine(){try{const a=actx();if(eng)return;const m=a.createGain();m.gain.value=0;m.connect(dst());
const lp=a.createBiquadFilter();lp.type='lowpass';lp.frequency.value=600;lp.Q.value=2;const sh=a.createWaveShaper(),cv2=new Float32Array(256);for(let i=0;i<256;i++)cv2[i]=Math.tanh((i/128-1)*3);sh.curve=cv2;
const mix=a.createGain();mix.gain.value=.5;const o1=a.createOscillator(),o2=a.createOscillator(),o3=a.createOscillator();o1.type='sawtooth';o2.type='square';o3.type='sawtooth';
const g2=a.createGain(),g3=a.createGain();g2.gain.value=.5;g3.gain.value=.3;o1.connect(sh);o2.connect(g2);g2.connect(sh);o3.connect(g3);g3.connect(sh);sh.connect(lp);lp.connect(mix);mix.connect(m);
const sq=a.createBufferSource();sq.buffer=noiseBuf();sq.loop=true;const sf=a.createBiquadFilter();sf.type='bandpass';sf.frequency.value=1100;sf.Q.value=9;const sg=a.createGain();sg.gain.value=0;sq.connect(sf);sf.connect(sg);sg.connect(m);
const tw=a.createOscillator();tw.type='sine';tw.frequency.value=900;const tg=a.createGain();tg.gain.value=0;tw.connect(tg);tg.connect(m);
[o1,o2,o3,sq,tw].forEach(n=>n.start());eng={g:m,o1,o2,o3,lp,mix,sg,sf,tg,tw,gear:1,dip:0,bp:false}}catch(e){}}
function engine(p){if(!eng||!ac)return;const t=ac.currentTime,vf=Math.max(0,p.vx*Math.cos(p.a)+p.vy*Math.sin(p.a)),sp=Math.hypot(p.vx,p.vy),B=[0,85,150,215,285,9999];
let g=1;while(g<5&&vf>=B[g])g++;if(g!==eng.gear){if(g>eng.gear)eng.dip=1;eng.gear=g}
const dt=Math.min(.05,t-(eng.lt||t));eng.lt=t;eng.dip=Math.max(0,eng.dip-dt*4);
const th=(keys.up||p.on)&&!p.dead?1:0,ratio=g<5?(vf-B[g-1])/(B[g]-B[g-1]):cl((vf-285)/200,0,1),rpm=900+(vf<20?th*2200:600+ratio*3800*(.6+.4*th))-eng.dip*1400,f=rpm/30;
eng.o1.frequency.setTargetAtTime(f*2,t,.05);eng.o2.frequency.setTargetAtTime(f,t,.05);eng.o3.frequency.setTargetAtTime(f*3.02,t,.05);
eng.lp.frequency.setTargetAtTime(260+rpm*.14+th*350,t,.06);eng.mix.gain.setTargetAtTime(.35+.45*th,t,.08);
const sl=p.drifting?Math.max(p.slip,120):p.slip;eng.sg.gain.setTargetAtTime(cl((sl-100)/220,0,1)*.04*cl(sp/150,0,1),t,.05);eng.sf.frequency.setTargetAtTime(850+sp*1.3,t,.1);
eng.tg.gain.setTargetAtTime(p.on?.015:0,t,.05);eng.tw.frequency.setTargetAtTime(800+sp*2.2,t,.08);if(eng.bp&&!p.on)noise(.4,4200,.7,.1,'bandpass');eng.bp=p.on;
eng.g.gain.setTargetAtTime(p.dead?0:.04+.07*cl(sp/220,0,1)+.03*th,t,.1)}
function mk(x,y,a,k){const T=TY[k];return{...T,k,max:T.hp,x,y,a,vx:0,vy:0,w:0,sn:0,inv:0,ta:a,mf:0,heat:0,lock:false,fcd:0,firing:false,ammo:0,pw:0,drifting:false,boost:100,boosting:false,on:false,flash:0,hitT:0,mode:'charge',tm:1,wa:0,sc:1,dead:false,slip:0}}
function banner(t){const b=$('banner');b.textContent=t;b.classList.remove('show');void b.offsetWidth;b.classList.add('show')}
function burst(x,y,n,col,sp){for(let i=0;i<n;i++){const a=rnd(0,6.28),s=rnd(.2,1)*sp;parts.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,l:rnd(.3,.7),ml:.7,col,s:rnd(1.5,3.5)})}}
function pop(x,y,txt,col){parts.push({x,y,vx:0,vy:-40,l:1,ml:1,col,txt})}
function startWave(){const n=Math.min(1+game.wave,7);Rgoal=Math.max(300,400-(game.wave-1)*12);game.intro=2.4;const base=rnd(0,6.28);
for(let i=0;i<n;i++){let k='R';const q=Math.random();if(game.wave>=2&&q<.3)k='S';else if(game.wave>=3&&q>.72)k='H';const an=base+i/n*6.283,rr=Rgoal*.72;
const c=mk(Math.cos(an)*rr,Math.sin(an)*rr,an+Math.PI,k);c.hp=c.max=Math.round(c.hp*(1+(game.wave-1)*.06));c.tm=rnd(.5,2);enemies.push(c)}
banner('Wave '+game.wave)}
function reset(){enemies=[];parts=[];picks=[];bul=[];gone.clear();runSeed=Math.random()*1e9|0;player=mk(0,0,-Math.PI/2,'P');game={state:'play',wave:1,score:0,time:0,intro:0,endT:0,pickT:9};R=Rgoal=400;skc.clearRect(0,0,1000,1000);if(mode==='solo')startWave()}
function drive(c,st,th,dt,dr){const fx=Math.cos(c.a),fy=Math.sin(c.a);let vf=c.vx*fx+c.vy*fy,vr=-c.vx*fy+c.vy*fx;
const on=c.boosting&&c.boost>0;c.sn+=(st-c.sn)*Math.min(1,11*dt);c.inv-=dt;c.pw=Math.max(0,(c.pw||0)-dt);
if(on){c.boost-=34*dt;th=1}else c.boost=Math.min(100,c.boost+(c.drifting?20:9)*dt);c.on=on;
if(th>0)vf+=th*c.acc*(on?1.7:1)*dt*(1-Math.max(0,vf)/(on?750:560));else if(th<0){if(vf>20)vf+=th*740*dt;else vf=Math.max(-140,vf+th*c.acc*.5*dt)}
vf*=Math.exp(-(dr?.9:.5)*dt);const sl=Math.abs(vr);c.drifting=(dr||sl>120)&&vf>90;
vr*=Math.exp(-c.grip*(dr?.22:1)*(sl>170?.75:1)*dt);
const tw=c.sn*c.turn*1.15*cl(vf/110,-1,1)/(1+Math.abs(vf)/520)*(dr?1.45:1);c.w+=(tw-c.w)*Math.min(1,7/Math.sqrt(c.m)*dt);c.a+=c.w*dt;
if(c.drifting&&Math.random()<dt*30)parts.push({x:c.x-fx*c.r,y:c.y-fy*c.r,vx:rnd(-15,15),vy:rnd(-15,15),l:.5,ml:.5,col:'#cfd6d6',s:rnd(3,6)});
c.vx=vf*fx-vr*fy;c.vy=vf*fy+vr*fx;c.x+=c.vx*dt;c.y+=c.vy*dt;c.slip=Math.abs(vr);
if(c.drifting||c.slip>85||on){const rx=-fy,ry=fx,bx=c.x-fx*c.r*.6+500,by=c.y-fy*c.r*.6+500;skc.fillStyle='rgba(0,0,0,.22)';skc.fillRect(bx+rx*c.r*.5-1,by+ry*c.r*.5-1,2.4,2.4);skc.fillRect(bx-rx*c.r*.5-1,by-ry*c.r*.5-1,2.4,2.4)}
c.hitT-=dt;c.flash-=dt}
function think(c,dt){if(game.intro>0){drive(c,0,0,dt);return}
c.tm-=dt;if(c.tm<=0){c.mode=c.mode==='charge'?'wander':'charge';c.tm=c.mode==='charge'?rnd(1.5,3):rnd(.8,1.6);c.wa=rnd(0,6.28)}
const p=player;let tx=p.x+p.vx*.35,ty=p.y+p.vy*.35;if(c.mode==='wander'||p.dead){tx=Math.cos(c.wa)*R*.5;ty=Math.sin(c.wa)*R*.5}
if(Math.hypot(c.x,c.y)>R-70){tx=0;ty=0}
const diff=wrap(Math.atan2(ty-c.y,tx-c.x)-c.a),dp=Math.hypot(p.x-c.x,p.y-c.y);
c.boosting=c.mode==='charge'&&!p.dead&&Math.abs(diff)<.15&&dp<260&&c.boost>30;
drive(c,cl(diff*2.5,-1,1),Math.abs(diff)<1.6?1:.35,dt);const pd=Math.atan2(p.y-c.y,p.x-c.x);gun(c,dt,!p.dead&&dp<360&&Math.abs(wrap(c.ta-pd))<.14&&c.k!=='S',[p],false)}
function collide(a,b){const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),m=(a.r+b.r)*(a.sc+b.sc)/2;if(d>=m||d===0)return;
const nx=dx/d,ny=dy/d,ov=m-d,tot=a.m+b.m;a.x-=nx*ov*b.m/tot;a.y-=ny*ov*b.m/tot;b.x+=nx*ov*a.m/tot;b.y+=ny*ov*a.m/tot;
const rv=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rv>=0)return;const j=-1.55*rv/(1/a.m+1/b.m);a.vx-=j*nx/a.m;a.vy-=j*ny/a.m;b.vx+=j*nx/b.m;b.vy+=j*ny/b.m;
const c=-rv;if(c<70||a.hitT>0||b.hitT>0)return;
const fa=Math.max(0,Math.cos(a.a)*nx+Math.sin(a.a)*ny),fb=Math.max(0,-(Math.cos(b.a)*nx+Math.sin(b.a)*ny));
if(!(b.inv>0))b.hp-=c*.045*(.35+.65*fa)*(1-.5*fb)*a.pow;if(!(a.inv>0))a.hp-=c*.045*(.35+.65*fb)*(1-.5*fa)*b.pow;
a.w-=(Math.cos(a.a)*ny-Math.sin(a.a)*nx)*j*.012/a.m;b.w+=(Math.cos(b.a)*ny-Math.sin(b.a)*nx)*j*.012/b.m;a.hitT=b.hitT=.12;a.flash=b.flash=.08;burst(a.x+nx*a.r,a.y+ny*a.r,Math.min(18,c/25|0),'#ffd36b',260);shake=Math.min(14,shake+c/40);snd(140+c/3,.16,.12,'sawtooth')}
function kill(c){c.dead=true;burst(c.x,c.y,c.fell?8:28,c.col,320);burst(c.x,c.y,14,'#ffb347',200);shake+=8;snd(110,.5,.2,'sawtooth');
if(c===player){game.endT=1.4}else{const pts=100+25*game.wave+(c.fell?50:0);game.score+=pts;pop(c.x,c.y,'+'+pts+(c.fell?' rim drop':''),'#efe9d8')}}
function update(dt){const p=player;game.time+=dt;
if(mode==='online')R+=(Net.R-R)*Math.min(1,5*dt);else if(game.intro>0){game.intro-=dt;R=Math.min(Rgoal,R+90*dt)}else R=Math.max(220,R-3*dt);
if(!p.dead){p.boosting=!!keys.boost;drive(p,keys.right-keys.left,keys.up-keys.down*.7,dt,!!keys.drift);aimCalc();gun(p,dt,keys.fire,mode==='online'?rem:enemies,true)}
for(const e of enemies)think(e,dt);bullets(dt);
const all=[p,...enemies].filter(c=>!c.dead);
for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++)collide(all[i],all[j]);
if(mode==='online'){syncRemotes(dt);if(!p.dead)for(const r of rem)rcol(p,r)}
for(const c of all){const d=Math.hypot(c.x,c.y);if(d>R&&mode!=='online'){c.hp-=45*dt;c.flash=.05;if(d>R+55){c.hp=0;c.fell=true}}c.sc=1-cl((d-R)/55,0,1)*.55;
if(c.hp<35&&Math.random()<dt*14)parts.push({x:c.x,y:c.y,vx:rnd(-20,20),vy:rnd(-20,20),l:.7,ml:.7,col:'#8a9496',s:rnd(3,6)});
if(c.on&&Math.random()<dt*40)parts.push({x:c.x-Math.cos(c.a)*c.r,y:c.y-Math.sin(c.a)*c.r,vx:-Math.cos(c.a)*80,vy:-Math.sin(c.a)*80,l:.25,ml:.25,col:'#ff9a3c',s:3})}
if(mode!=='online')for(const c of all)if(c.hp<=0)kill(c);
enemies=enemies.filter(e=>!e.dead);
game.pickT-=dt;if(mode==='solo'&&game.pickT<=0&&picks.length<2&&!p.dead){const a=rnd(0,6.28),r=rnd(0,R*.6);picks.push({x:Math.cos(a)*r,y:Math.sin(a)*r});game.pickT=13}
if(!p.dead)picks=picks.filter(k=>{if(Math.hypot(k.x-p.x,k.y-p.y)<p.r+14){p.hp=Math.min(p.max,p.hp+35);pop(p.x,p.y-20,'+35 armor','#7fd6a4');snd(500,.2,.1,'sine');return false}return true});
if(!p.dead)for(const it of ammoItems()){if(Math.hypot(it.x-p.x,it.y-p.y)<p.r+16){if(mode==='online'){Net.pick(it.id);continue}p.ammo=Math.min(100,p.ammo+it.n);if(it.ty==='P')p.pw=8;if(it.ty==='S')p.inv=4;gone.add(it.id);pop(p.x,p.y-22,'+'+it.n+' ammo'+(it.ty==='P'?', power shots':it.ty==='S'?', shield':''),'#ffe27a');noise(.05,2600,2,.12,'bandpass');thump(500,300,.08,.08)}}
if(mode==='solo'&&!enemies.length&&!p.dead&&game.intro<=0){game.score+=250;game.wave++;p.hp=Math.min(p.max,p.hp+25);p.boost=100;startWave()}
for(const q of parts){q.x+=q.vx*dt;q.y+=q.vy*dt;q.l-=dt}parts=parts.filter(q=>q.l>0);
shake*=Math.exp(-6*dt);camx+=(p.x*.5+p.vx*.12-camx)*Math.min(1,4*dt);camy+=(p.y*.5+p.vy*.12-camy)*Math.min(1,4*dt);
if(p.dead&&mode==='solo'){game.endT-=dt;if(game.endT<=0)over()}engine(p);if(mode==='online')Net.sendState(p,dt)}
function over(){game.state='over';Save.d.runs++;Save.d.score+=game.score;if(game.score>best){best=game.score;Save.d.best=best;if(best>0)CG.happy()}Save.write();
$('ot').textContent='Wrecked on wave '+game.wave;$('op').textContent='Score '+game.score.toLocaleString()+'. Best '+best.toLocaleString()+'.';$('oh').textContent='Ram from the front, and stay off the rim.';
$('go').textContent='Solo again';$('mb').hidden=false;$('om').hidden=true;$('rw').hidden=!CG.adsOK();$('rv').hidden=!(CG.adsOK()&&!game.revived);$('ra').hidden=!CG.adsOK();
if(eng)eng.g.gain.value=0;$('ov').hidden=false;$('hud').hidden=true}
function car(c){if(c.dead)return;const k=c.r/16;ctx.save();if(c.inv>0&&Math.floor(game.time*12)%2)ctx.globalAlpha=.45;ctx.translate(c.x,c.y);ctx.scale(c.sc,c.sc);
ctx.fillStyle='rgba(0,0,0,.3)';ctx.beginPath();ctx.ellipse(3,4,19*k,12*k,c.a,0,6.283);ctx.fill();
ctx.rotate(c.a);ctx.scale(k,k);ctx.fillStyle='#111';for(const[x,y]of[[-10,-11.5],[8,-11.5],[-10,8.5],[8,8.5]])ctx.fillRect(x,y,7,3);
if(c.on){ctx.fillStyle='#ff9a3c';ctx.beginPath();ctx.moveTo(-17,-5);ctx.lineTo(-17-rnd(14,24),0);ctx.lineTo(-17,5);ctx.fill()}
ctx.fillStyle=c.flash>0?'#fff':c.col;ctx.beginPath();ctx.roundRect(-17,-10,34,20,5);ctx.fill();
ctx.fillStyle='rgba(15,25,28,.75)';ctx.fillRect(1,-7,8,14);ctx.fillRect(-12,-7,5,14);
ctx.fillStyle='#efe9d8';ctx.fillRect(15,-8,2.5,4);ctx.fillRect(15,4,2.5,4);
if(c.k==='H'){ctx.fillStyle='rgba(255,255,255,.35)';ctx.fillRect(15,-10,2.5,20)}
ctx.save();ctx.rotate(c.ta-c.a);ctx.fillStyle='#1b2426';ctx.beginPath();ctx.arc(-1,0,5.5,0,6.283);ctx.fill();ctx.fillStyle='#d5dcdc';ctx.fillRect(3,-4.2,14,2.4);ctx.fillRect(3,1.8,14,2.4);if(c.mf>0){ctx.fillStyle='#ffe27a';ctx.fillRect(17,-4.6,7,3.2);ctx.fillRect(17,1.4,7,3.2)}ctx.restore();
ctx.restore();
if(c!==player&&c.hp<c.max){ctx.fillStyle='rgba(0,0,0,.5)';ctx.fillRect(c.x-15,c.y-c.r-14,30,4);ctx.fillStyle='#e4573d';ctx.fillRect(c.x-15,c.y-c.r-14,30*cl(c.hp/c.max,0,1),4)}if(c.nick){ctx.fillStyle='#efe9d8';ctx.font='600 13px Barlow,sans-serif';ctx.textAlign='center';ctx.fillText(c.nick,c.x,c.y-c.r-20)}}
function drawOld(){ctx.setTransform(DPR,0,0,DPR,0,0);ctx.fillStyle='#150f14';ctx.fillRect(0,0,W,H);
const sx=shake?rnd(-shake,shake):0,sy=shake?rnd(-shake,shake):0;
ctx.setTransform(DPR*S,0,0,DPR*S,DPR*(W/2-camx*S+sx),DPR*(H/2-camy*S+sy));
ctx.setLineDash([22,22]);ctx.lineWidth=14;ctx.strokeStyle='#e4573d';ctx.beginPath();ctx.arc(0,0,R+7,0,6.283);ctx.stroke();ctx.setLineDash([]);
ctx.fillStyle='#2c3f45';ctx.beginPath();ctx.arc(0,0,R,0,6.283);ctx.fill();
ctx.save();ctx.beginPath();ctx.arc(0,0,R,0,6.283);ctx.clip();ctx.drawImage(sk,-500,-500);ctx.restore();
ctx.strokeStyle='rgba(239,233,216,.28)';ctx.lineWidth=3;for(const f of[.33,.66]){ctx.beginPath();ctx.arc(0,0,R*f,0,6.283);ctx.stroke()}
ctx.beginPath();ctx.moveTo(-R*.33,0);ctx.lineTo(R*.33,0);ctx.moveTo(0,-R*.33);ctx.lineTo(0,R*.33);ctx.stroke();
for(const k of picks){ctx.fillStyle='rgba(127,214,164,.25)';ctx.beginPath();ctx.arc(k.x,k.y,16,0,6.283);ctx.fill();ctx.fillStyle='#7fd6a4';ctx.fillRect(k.x-9,k.y-3,18,6);ctx.fillRect(k.x-3,k.y-9,6,18)}
for(const it of ammoItems()){const pu=1+.12*Math.sin(game.time*6);ctx.save();ctx.translate(it.x,it.y);ctx.scale(pu,pu);const c0=it.ty==='P'?'#ff5a3c':it.ty==='S'?'#6fb1e8':it.ty==='H'?'#7fd6a4':'#f2c230';ctx.fillStyle=c0+'44';ctx.beginPath();ctx.arc(0,0,20,0,6.283);ctx.fill();ctx.fillStyle=c0;ctx.fillRect(-10,-8,20,16);ctx.fillStyle='#2c3f45';for(let i=-1;i<=1;i++)ctx.fillRect(i*5.5-1.5,-5,3,10);ctx.restore()}
for(const e of enemies)car(e);for(const r of rem)car(r);car(player);
if(aimOn&&!player.dead){const wx=(ptr.x-W/2)/S+camx,wy=(ptr.y-H/2)/S+camy;ctx.strokeStyle='#efe9d8';ctx.lineWidth=2;ctx.beginPath();ctx.arc(wx,wy,9,0,6.283);ctx.moveTo(wx-14,wy);ctx.lineTo(wx-5,wy);ctx.moveTo(wx+5,wy);ctx.lineTo(wx+14,wy);ctx.moveTo(wx,wy-14);ctx.lineTo(wx,wy-5);ctx.moveTo(wx,wy+5);ctx.lineTo(wx,wy+14);ctx.stroke()}
for(const b of bul){ctx.fillStyle=b.pw?'#7fe3ff':b.o===player?'#ffe27a':'#ff7a5c';ctx.save();ctx.translate(b.x,b.y);ctx.rotate(Math.atan2(b.vy,b.vx));ctx.fillRect(-7,-1.1,9,2.2);ctx.restore()}
for(const q of parts){ctx.globalAlpha=cl(q.l/q.ml,0,1);ctx.fillStyle=q.col;if(q.txt){ctx.font='800 20px "Big Shoulders Display",Impact,sans-serif';ctx.textAlign='center';ctx.fillText(q.txt,q.x,q.y)}else ctx.fillRect(q.x,q.y,q.s,q.s)}ctx.globalAlpha=1}
function hud(){const p=player;$('wave').textContent=mode==='online'?'Derby '+Net.clock():'Wave '+game.wave;$('score').textContent=mode==='online'?kos+' KO':game.score.toLocaleString();if(mode==='online')lbUpdate();$('hp').style.width=cl(p.hp/p.max*100,0,100)+'%';$('bo').style.width=cl(p.boost,0,100)+'%';$('ht').style.width=cl(p.ammo,0,100)+'%';$('am').textContent='Ammo '+p.ammo+(p.pw>0?'  power '+Math.ceil(p.pw):'')}
function init3(){rd=new THREE.WebGLRenderer({canvas:cv,antialias:!Q.low,powerPreference:'high-performance'});rd.setPixelRatio(DPR);rd.setSize(W,H,false);rd.shadowMap.enabled=Q.shadow;
scene=new THREE.Scene();scene.background=new THREE.Color(0x150f14);scene.fog=new THREE.Fog(0x150f14,1000,2200);cam=new THREE.PerspectiveCamera(45,W/H,10,4000);
scene.add(new THREE.HemisphereLight(0xffffff,0x3a4a4e,.85));sun=new THREE.DirectionalLight(0xffffff,.9);sun.castShadow=true;sun.shadow.mapSize.set(Q.low?512:1024,Q.low?512:1024);const sc=sun.shadow.camera;sc.left=sc.bottom=-320;sc.right=sc.top=320;sc.near=50;sc.far=1200;scene.add(sun,sun.target);
const pit=new THREE.Mesh(new THREE.PlaneGeometry(6000,6000),new THREE.MeshBasicMaterial({color:0x3a1512}));pit.rotation.x=-Math.PI/2;pit.position.y=-140;scene.add(pit);
rim3=new THREE.Mesh(new THREE.CylinderGeometry(1,1,40,64),new THREE.MeshStandardMaterial({color:0xc8452b,roughness:.8}));scene.add(rim3);
fl3=new THREE.Mesh(new THREE.CylinderGeometry(1,1,40,64),new THREE.MeshStandardMaterial({color:0x2c3f45,roughness:.95}));fl3.receiveShadow=true;scene.add(fl3);
skTex=new THREE.CanvasTexture(sk);skTex.minFilter=THREE.LinearFilter;skTex.generateMipmaps=false;
const sp=new THREE.Mesh(new THREE.PlaneGeometry(1000,1000),new THREE.MeshBasicMaterial({map:skTex,transparent:true,depthWrite:false}));sp.rotation.x=-Math.PI/2;sp.position.y=.3;scene.add(sp);
for(const f of[.33,.66]){const m=new THREE.Mesh(new THREE.RingGeometry(.985,1,64),new THREE.MeshBasicMaterial({color:0xefe9d8,transparent:true,opacity:.3,depthWrite:false,side:THREE.DoubleSide}));m.rotation.x=-Math.PI/2;m.position.y=.5;m.userData.f=f;scene.add(m);rings3.push(m)}
pg=new THREE.BufferGeometry();pp=new Float32Array(PN*3);pc=new Float32Array(PN*3);pg.setAttribute('position',new THREE.BufferAttribute(pp,3));pg.setAttribute('color',new THREE.BufferAttribute(pc,3));
const pts=new THREE.Points(pg,new THREE.PointsMaterial({size:7,vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));pts.frustumCulled=false;scene.add(pts);
bGeo=new THREE.BoxGeometry(14,2.5,2.5);bm={y:new THREE.MeshBasicMaterial({color:0xffe27a}),r:new THREE.MeshBasicMaterial({color:0xff7a5c}),c:new THREE.MeshBasicMaterial({color:0x7fe3ff})};resize()}
function mkCar3(c){const g=new THREE.Group(),col=new THREE.MeshStandardMaterial({color:c.col,roughness:.5,metalness:.2});
const body=new THREE.Mesh(new THREE.BoxGeometry(34,8,20),col);body.position.y=7;body.castShadow=true;g.add(body);
const cab=new THREE.Mesh(new THREE.BoxGeometry(15,7,16),new THREE.MeshStandardMaterial({color:0x10191b,roughness:.2,metalness:.6}));cab.position.set(-3,13.5,0);cab.castShadow=true;g.add(cab);
const wm=new THREE.MeshStandardMaterial({color:0x0b0b0b,roughness:.9}),wg=new THREE.CylinderGeometry(4.2,4.2,4,12);
for(const[x,z]of[[-10,-11],[10,-11],[-10,11],[10,11]]){const w=new THREE.Mesh(wg,wm);w.rotation.x=Math.PI/2;w.position.set(x,4.2,z);g.add(w)}
const hl=new THREE.MeshBasicMaterial({color:0xefe9d8});for(const z of[-7,7]){const h=new THREE.Mesh(new THREE.BoxGeometry(1.5,2.5,4),hl);h.position.set(17,8,z);g.add(h)}
const tp=new THREE.Group();tp.position.set(-1,18,0);tp.add(new THREE.Mesh(new THREE.CylinderGeometry(5.5,5.5,3,14),new THREE.MeshStandardMaterial({color:0x1b2426})));
const bmt=new THREE.MeshStandardMaterial({color:0xd5dcdc,metalness:.6,roughness:.3});for(const z of[-3,3]){const b=new THREE.Mesh(new THREE.BoxGeometry(15,2.2,2.2),bmt);b.position.set(10,1,z);tp.add(b)}
const mf=new THREE.Mesh(new THREE.BoxGeometry(6,3,9),new THREE.MeshBasicMaterial({color:0xffe27a}));mf.position.set(19,1,0);mf.visible=false;tp.add(mf);g.add(tp);
const fl=new THREE.Mesh(new THREE.ConeGeometry(4,16,8),new THREE.MeshBasicMaterial({color:0xff9a3c}));fl.rotation.z=Math.PI/2;fl.position.set(-25,8,0);fl.visible=false;g.add(fl);
g.userData={col,tp,mf,fl,body};scene.add(g);return g}
function sync3(){const live=[];if(!player.dead)live.push(player);for(const e of enemies)live.push(e);for(const r of rem)if(!r.dead)live.push(r);const seen=new Set();
for(const c of live){let g=meshes.get(c);if(!g){g=mkCar3(c);meshes.set(c,g)}seen.add(c);const u=g.userData;g.position.set(c.x,-(1-c.sc)*40,c.y);g.rotation.y=-c.a;g.scale.setScalar(c.r/16*c.sc);
u.tp.rotation.y=-(c.ta-c.a);u.mf.visible=c.mf>0;u.fl.visible=!!c.on;u.col.emissive.setHex(c.flash>0?0xffffff:0);u.body.rotation.x=cl(-c.w*.04,-.12,.12);g.visible=!(c.inv>0&&Math.floor(game.time*12)%2)}
for(const[c,g]of meshes)if(!seen.has(c)){scene.remove(g);g.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material&&o.material.dispose)o.material.dispose()});meshes.delete(c)}}
function items3(){const L=ammoItems(),C={A:0xf2c230,P:0xff5a3c,S:0x6fb1e8,H:0x7fd6a4};
while(cratePool.length<L.length){const m=new THREE.Mesh(new THREE.BoxGeometry(14,10,14),new THREE.MeshStandardMaterial({color:0xf2c230}));m.castShadow=true;scene.add(m);cratePool.push(m)}
cratePool.forEach((m,i)=>{const it=L[i];m.visible=!!it;if(it){m.position.set(it.x,8+Math.sin(game.time*4+i)*2,it.y);m.rotation.y=game.time*1.5;m.material.color.setHex(C[it.ty]);m.material.emissive.setHex(C[it.ty]);m.material.emissiveIntensity=.35}});
while(pickPool.length<picks.length){const g=new THREE.Group(),mt=new THREE.MeshStandardMaterial({color:0x7fd6a4,emissive:0x7fd6a4,emissiveIntensity:.3});g.add(new THREE.Mesh(new THREE.BoxGeometry(18,5,6),mt),new THREE.Mesh(new THREE.BoxGeometry(6,5,18),mt));scene.add(g);pickPool.push(g)}
pickPool.forEach((g,i)=>{const k=picks[i];g.visible=!!k;if(k){g.position.set(k.x,7,k.y);g.rotation.y=game.time*2}})}
function bullets3(){while(bulPool.length<bul.length){const m=new THREE.Mesh(bGeo,bm.y);scene.add(m);bulPool.push(m)}
bulPool.forEach((m,i)=>{const b=bul[i];m.visible=!!b;if(b){m.position.set(b.x,10,b.y);m.rotation.y=-Math.atan2(b.vy,b.vx);m.material=b.pw?bm.c:b.o===player?bm.y:bm.r}})}
function parts3(){let n=0;for(const q of parts){if(q.txt||n>=PN)continue;q.c=q.c||new THREE.Color(q.col);const f=cl(q.l/q.ml,0,1),i=n*3;pp[i]=q.x;pp[i+1]=5+(1-f)*14;pp[i+2]=q.y;pc[i]=q.c.r*f;pc[i+1]=q.c.g*f;pc[i+2]=q.c.b*f;n++}
pg.setDrawRange(0,n);pg.attributes.position.needsUpdate=true;pg.attributes.color.needsUpdate=true}
function proj(x,y,z){const v=new THREE.Vector3(x,y,z).project(cam);return v.z>1||v.z<-1?[-9999,-9999]:[(v.x*.5+.5)*W,(-v.y*.5+.5)*H]}
function overlay(){ctx.setTransform(DPR,0,0,DPR,0,0);ctx.clearRect(0,0,W,H);ctx.textAlign='center';
for(const c of[...enemies,...rem]){if(c.dead)continue;const[x,y]=proj(c.x,32,c.y);if(c.hp<c.max){ctx.fillStyle='rgba(0,0,0,.55)';ctx.fillRect(x-16,y-8,32,5);ctx.fillStyle='#e4573d';ctx.fillRect(x-16,y-8,32*cl(c.hp/c.max,0,1),5)}if(c.nick){ctx.fillStyle='#efe9d8';ctx.font='600 13px Barlow,sans-serif';ctx.fillText(c.nick,x,y-14)}}
for(const q of parts)if(q.txt){const[x,y]=proj(q.x,26+(1-q.l/q.ml)*30,q.y);ctx.globalAlpha=cl(q.l/q.ml,0,1);ctx.fillStyle=q.col;ctx.font='800 20px "Big Shoulders Display",Impact,sans-serif';ctx.fillText(q.txt,x,y)}
ctx.globalAlpha=1;if(aimOn&&!player.dead&&game.state==='play'){const x=ptr.x,y=ptr.y;ctx.strokeStyle='#efe9d8';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,9,0,6.283);ctx.moveTo(x-14,y);ctx.lineTo(x-5,y);ctx.moveTo(x+5,y);ctx.lineTo(x+14,y);ctx.moveTo(x,y-14);ctx.lineTo(x,y-5);ctx.moveTo(x,y+5);ctx.lineTo(x,y+14);ctx.stroke()}}
function draw2d(){S=Math.max(.5,Math.min(W,H)/700);if(cv.style.visibility!=='hidden')cv.style.visibility='hidden';drawOld()}
function draw(){if(camMode===3||!rd){draw2d();return}if(cv.style.visibility==='hidden')cv.style.visibility='visible';fr3++;const asp=W/H,dist=700*Math.max(1,Math.pow(1/asp,.8)),sx=shake?rnd(-shake,shake):0,sy=shake?rnd(-shake,shake):0;
const p=player,fv=[62,78,45][camMode];if(cam.fov!==fv){cam.fov=fv;cam.near=3;cam.updateProjectionMatrix()}
if(camMode===1)ch=p.a;else ch+=wrap(p.a-ch)*Math.min(1,5*fdt);const fx=Math.cos(ch),fz=Math.sin(ch);cpx+=(p.x-cpx)*Math.min(1,12*fdt);cpz+=(p.y-cpz)*Math.min(1,12*fdt);let lx=camx,lz=camy;
if(camMode===0){cam.position.set(cpx-fx*95+sx,50,cpz-fz*95+sy);cam.lookAt(cpx+fx*70,6,cpz+fz*70);lx=cpx;lz=cpz}
else if(camMode===1){cam.position.set(p.x-fx*2+sx,14.5,p.y-fz*2+sy);cam.lookAt(p.x+fx*100,12,p.y+fz*100);lx=p.x;lz=p.y}
else{cam.position.set(camx+sx,dist*.8,camy+dist*.6+sy);cam.lookAt(camx,0,camy)}
sun.position.set(lx+200,420,lz+140);sun.target.position.set(lx,0,lz);
fl3.scale.set(R,1,R);fl3.position.y=-20;rim3.scale.set(R+14,1,R+14);rim3.position.y=-20.6;for(const m of rings3){const s=R*m.userData.f;m.scale.set(s,s,1)}
if(fr3%5===0)skTex.needsUpdate=true;sync3();items3();bullets3();parts3();rd.render(scene,cam);overlay()}
let last=performance.now();
let pEma=.016,pBad=0;
function perf(dt){if(!rd||document.hidden)return;pEma+=(dt-pEma)*.05;if(pEma>.03){pBad+=dt;if(pBad>2){pBad=0;pEma=.016;if(Q.shadow){Q.shadow=false;rd.shadowMap.enabled=false;sun.castShadow=false;scene.traverse(o=>{if(o.material)o.material.needsUpdate=true})}else if(Q.dpr>1){Q.dpr=1;resize()}}}else pBad=0}
function loop(t){const dt=Math.min(.033,(t-last)/1000);fdt=dt;last=t;perf(dt);const paused=Pause.any();
if(game.state==='play'&&!paused){update(dt);hud()}else if(game.state==='title'){shake=0}
CG.playing(game.state==='play'&&!paused&&!(mode==='solo'&&player.dead));draw();requestAnimationFrame(loop)}
$('go').onclick=async()=>{if(CG.busy)return;await adBreak();begin('solo')};
$('gl').onclick=()=>{omPanel('choose');msg('')};
$('qm').onclick=()=>goOnline('quick');$('hb').onclick=()=>goOnline('create');
$('jb').onclick=()=>{omPanel('join');$('ci').focus()};
$('jg').onclick=()=>{const c=($('ci').value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(c.length<4)return msg('Enter the 4-character code.');goOnline('join',c)};
$('ci').onkeydown=e=>{if(e.key==='Enter')$('jg').click()};
$('ob').onclick=()=>{if(!$('rl').hidden){leaveOnline()}else if(!$('jr').hidden){omPanel('choose');msg('')}else showMain()};
$('hs').onclick=()=>Net.start();
$('iv').onclick=async()=>{const l=CG.inviteLink(Net.room.code);try{await navigator.clipboard.writeText(l);$('rs').textContent='Invite link copied. Send it to your friends.'}catch(e){$('rs').textContent='Invite link: '+l}};
$('rv').onclick=revive;$('ra').onclick=ammoReward;
document.querySelectorAll('.mtb').forEach(b=>b.onclick=()=>{userMuted=!userMuted;Save.d.muted=userMuted;Save.write();setMuted()});
$('shield').onclick=()=>{if(Pause.r.has('user'))Pause.set('user',false)};
$('lv').onclick=()=>leaveOnline();$('cb').onclick=setCam;addEventListener('keydown',e=>{if(e.code==='KeyC'&&!e.repeat&&e.target.tagName!=='INPUT')setCam()});cv.addEventListener('pointerdown',e=>{ptr.x=e.offsetX;ptr.y=e.offsetY;aimOn=true;if(e.pointerType==='mouse')keys.fire=1});cv.addEventListener('pointermove',e=>{ptr.x=e.offsetX;ptr.y=e.offsetY;aimOn=true});addEventListener('pointerup',e=>{if(e.pointerType==='mouse')keys.fire=0});
try{init3()}catch(e){rd=null;console.warn('3D view unavailable, using the 2D view instead',e)}
reset();game.state='title';requestAnimationFrame(loop);
boot();
