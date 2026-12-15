(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const canvas = $('#game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const ui = {
    overlay: $('#startOverlay'), toast: $('#toast'), stage: $('#hudStage'), set: $('#hudSet'),
    timer: $('#hudTimer'), state: $('#hudState'), message: $('#screenMessage'), mode: $('#modeName'),
    clearance: $('#clearanceNum'), score: $('#scoreVal'), iq: $('#iqVal'), chain: $('#chainVal'),
    support: $('#supportVal'), progress: $('#stageProgress'), rank: $('#rankChip'), chat: $('#chatFeed'),
    hall: $('#highScores'), seed: $('#seedInput'), lab: $('#labDialog'), pause: $('#pauseDialog'),
    editor: $('#editorGrid')
  };
  const COLORS = { N:'#e5edf1', A:'#76f2a2', F:'#ff5268' };
  const TAU = Math.PI * 2;
  const WORLD = { w: 1280, h: 700 };
  let games = [];
  let mode = 'story';
  let paused = false;
  let gameStarted = false;
  let seedValue = 'MOAI-05';
  let lastNow = performance.now();
  let moveClock = new Map();
  let toastTimer = 0;
  let dpr = 1;
  let customRows = null;
  let audioCtx = null;
  let soundOn = true;
  let speedMultiplier = 1;
  let flash = 0;
  let nextBotLine = 0;

  function hashSeed(s) {
    let h = 2166136261 >>> 0;
    for (let i=0; i<s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0 || 0x51f15e;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a += 0x6D2B79F5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeRng(seed) { return rng(hashSeed(String(seed))); }
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const pad = (n, len=2) => String(n).padStart(len,'0');
  const fmtScore = (n) => String(Math.max(0,Math.floor(n))).padStart(6,'0');
  const elapsedFmt = (ms) => { const s=Math.floor(ms/1000); return `${pad(Math.floor(s/60))}:${pad(s%60)}`; };

  class Board {
    constructor(opts={}) {
      this.opts = opts;
      this.rng = makeRng(`${seedValue}|${opts.player||1}`);
      this.playerNo = opts.player || 1;
      this.score = 0; this.cubesCleared = 0; this.cubesMissed = 0; this.forbiddenCaught = 0;
      this.chain = 0; this.maxChain = 0; this.support = 24; this.maxSupport = 24;
      this.lives = 3; this.stage = 0; this.setIndex = 0; this.width = 4; this.depth = 15;
      this.player = { x:1, z:12 }; this.cubes = []; this.pending = []; this.marker = null; this.powers=[];
      this.effects=[]; this.waveTotal=0; this.waveCleared=0; this.waveMissed=0; this.waveForbidden=0;
      this.perfect=true; this.transitionAt=0; this.failed=false; this.finished=false; this.startTime=performance.now();
      this.lastStep=performance.now(); this.interval=1000; this.totalScoreAtStart=0; this.message='READY'; this.hitFlash=0;
      this.lastCapture=0; this.patternRows=null; this.attackTarget=100; this.attackGenerated=0; this.attackResolved=0;
      this.serial=0; this.invulnerableUntil=0; this.continues=1; this.grade='WORM';
      this.startRun(opts.mode||'story');
    }
    startRun(runMode) {
      this.runMode=runMode;
      this.score=0; this.cubesCleared=0; this.cubesMissed=0; this.forbiddenCaught=0; this.chain=0; this.maxChain=0;
      this.stage=0; this.setIndex=0; this.support=runMode==='attack'?30:24; this.maxSupport=this.support;
      this.lives=3; this.failed=false; this.finished=false; this.startTime=performance.now(); this.continues=1;
      this.rng=makeRng(`${seedValue}|pattern`); this.beginStage();
    }
    beginStage() {
      if (this.runMode==='attack') {
        this.stage=0; this.setIndex=0; this.width=5; this.depth=15;
        this.support=30; this.maxSupport=30;
        this.startWave(this.makeAttackRows());
        this.message='100 CUBE ATTACK'; return;
      }
      if (this.runMode==='practice') {
        this.stage=0; this.setIndex=0; this.width=6; this.depth=15; this.support=20; this.maxSupport=20;
        this.startWave(customRows && customRows.length ? customRows.map(r=>r.slice()) : this.makeRows(5,6));
        this.message='WORM LAB'; return;
      }
      if (this.stage>=9) { this.finished=true; this.message='CAMPAIGN CLEARED'; return; }
      this.width=4+Math.min(3,Math.floor(this.stage/2));
      this.depth=15;
      this.setIndex=0;
      this.beginSet();
    }
    beginSet() {
      const rowCount=3+this.stage+Math.floor(this.stage/2);
      const rows=this.makeRows(rowCount,this.width);
      this.startWave(rows);
      this.message=`STAGE ${pad(this.stage+1)} · SET ${pad(this.setIndex+1)}`;
    }
    startWave(rows) {
      this.cubes=[]; this.pending=[]; this.marker=null; this.powers=[]; this.effects=[];
      this.player={x:Math.floor(this.width/2),z:this.depth-3};
      this.waveTotal=0; this.waveRequired=0; this.waveCleared=0; this.waveMissed=0; this.waveForbidden=0; this.perfect=true; this.transitionAt=0;
      this.pending=rows.map(row=>row.slice());
      this.pending.forEach(row=>{this.waveTotal+=row.filter(Boolean).length;this.waveRequired+=row.filter(x=>x&&x!=='F').length;});
      this.attackGenerated=0; this.attackResolved=0;
      this.interval=Math.max(430,(this.runMode==='attack'?760:1120-this.stage*40)/speedMultiplier);
      this.lastStep=performance.now();
      this.grade='WORM';
      if(this.runMode==='attack') this.attackTarget=100;
    }
    makeRows(count,width) {
      const out=[];
      for(let r=0;r<count;r++) {
        const row=Array(width).fill(null);
        const fill=0.48+Math.min(.19,this.stage*.018);
        let has=false;
        for(let x=0;x<width;x++) if(this.rng()<fill) { row[x]=this.rollType(); has=true; }
        if(!has) row[Math.floor(this.rng()*width)]=this.rollType();
        out.push(row);
      }
      return out;
    }
    makeAttackRows() {
      const rows=[];
      for(let i=0;i<100;i++) {
        const row=Array(5).fill(null);
        row[Math.floor(this.rng()*5)]=this.rollType();
        rows.push(row);
      }
      return rows;
    }
    rollType() {
      const n=this.rng();
      const forbidden=.08+this.stage*.012;
      const advantage=.07+this.stage*.009;
      if(n<forbidden) return 'F';
      if(n<forbidden+advantage) return 'A';
      return 'N';
    }
    spawnRow(row) {
      for(let x=0;x<row.length;x++) {
        const type=row[x]; if(!type) continue;
        const c={id:++this.serial,x,z:0,prevZ:0,type,born:performance.now(),landAt:0,fall:0};
        this.cubes.push(c); this.attackGenerated++;
      }
    }
    currentStep(now) {
      if(this.failed||this.finished||paused||!gameStarted) return;
      if(this.transitionAt) {
        if(now>=this.transitionAt) this.advanceWave();
        return;
      }
      if(now-this.lastStep < this.interval) return;
      this.lastStep=now;
      const prevs=new Map();
      for(const c of this.cubes) { c.prevZ=c.z; c.z += 1; prevs.set(c.id,c.prevZ); }
      if(this.pending.length) this.spawnRow(this.pending.shift());
      this.resolveImpacts(now,prevs);
      this.resolveCrossings(now,prevs);
      this.cubes=this.cubes.filter(c=>!c.removed);
      if(this.support<=0) { this.fail('THE PLATFORM HAS GIVEN UP ON YOU'); return; }
      if(this.runMode==='attack' && this.attackResolved>=100 && !this.pending.length && !this.cubes.length) {
        this.finished=true; this.message=`ATTACK REVIEW · ${this.cubesCleared} CLEAN CATCHES`; onGameEnd(this); return;
      }
      if(!this.pending.length && !this.cubes.length) this.finishWave(now);
    }
    resolveImpacts(now,prevs) {
      if(this.marker && this.marker.hitUntil && now>this.marker.hitUntil) {
        this.marker=null; this.message='MISSED THE WINDOW'; this.chain=0; this.perfect=false; say('PATCH','we had the timing window. you had other plans.');
      }
      for(const c of this.cubes) {
        if(c.z>=0 && this.marker && this.marker.x===c.x && this.marker.z===c.z && (prevs.get(c.id)??-1)<this.marker.z) {
          this.marker.hitId=c.id; this.marker.hitUntil=now+this.interval*.92; c.landAt=now;
          this.message='PRESS SPACE — NOW'; say('SPLAT','CUBE ON THE MARK. DO THE THING.'); sound('impact');
        }
      }
    }
    resolveCrossings(now,prevs) {
      for(const c of this.cubes) {
        if(c.z>=this.depth-1) {
          c.removed=true; this.attackResolved++;
          if(c.type==='F') { this.score+=20; continue; }
          this.cubesMissed++; this.waveMissed++; this.perfect=false; this.chain=0;
          if(this.runMode!=='practice') {
            this.support-=1/Math.max(1,this.width-1);
            if(Math.floor(this.support)<Math.floor(this.support+1/Math.max(1,this.width-1))) {
              this.message='PLATFORM ROW LOST'; sound('error'); say('GOBLIN','there goes the house deposit.');
            }
          }
        }
        const was=prevs.get(c.id) ?? -1;
        if(c.z===this.player.z && was<this.player.z && c.x===this.player.x) {
          if(this.marker && this.marker.hitId===c.id && now<=this.marker.hitUntil) continue;
          this.hitPlayer(c,now);
        }
      }
    }
    hitPlayer(c,now) {
      if(now<this.invulnerableUntil) return;
      this.lives--; this.support-=2; this.perfect=false; this.chain=0; this.hitFlash=1; c.removed=true;
      this.message=`CRUSHED · ${this.lives} RETRIES LEFT`; sound('hit');
      say('WORM','you have been converted into a floor decoration.');
      if(this.lives<=0) { this.fail('OPERATOR FLATTENED'); return; }
      this.invulnerableUntil=now+1100;
      if(this.runMode==='attack') this.attackResolved++;
      this.player={x:(this.player.x+1)%this.width,z:this.depth-3};
      if(this.marker && this.marker.x===c.x && this.marker.z===c.z) this.marker=null;
    }
    actionMark() {
      const p=this.player;
      const markerHere=this.marker && this.marker.x===p.x && this.marker.z===p.z;
      if(markerHere && this.marker.hitId) {
        const c=this.cubes.find(x=>x.id===this.marker.hitId);
        if(c && performance.now()<=this.marker.hitUntil) { this.capture(c); return; }
      }
      if(markerHere && !this.marker.hitId) { this.message='MARK ARMED · HOLD YOUR NERVE'; sound('tick'); return; }
      if(this.powers.some(q=>q.x===p.x&&q.z===p.z)) { this.message='GREEN TILE: PRESS E'; sound('tick'); return; }
      this.marker={x:p.x,z:p.z,hitId:null,hitUntil:0,placed:performance.now()};
      this.message='MARK PLACED'; sound('mark');
    }
    actionPower() {
      const p=this.player;
      const i=this.powers.findIndex(q=>q.x===p.x&&q.z===p.z);
      if(i<0) { this.message='NO ADVANTAGE TILE HERE'; sound('error'); return; }
      const power=this.powers[i];
      const targets=this.cubes.filter(c=>Math.abs(c.x-power.x)<=1 && Math.abs(c.z-power.z)<=1 && c.type!=='F');
      if(!targets.length) { this.message='BLAST ARMED · WAIT FOR CUBES'; sound('tick'); return; }
      this.powers.splice(i,1);
      let removed=0;
      for(const c of targets) {
        c.removed=true; removed++;
        this.waveCleared++; this.cubesCleared++; this.attackResolved++;
        this.score+=150+25*this.chain;
        if(c.type==='A') this.powers.push({x:c.x,z:c.z,born:performance.now()});
      }
      this.cubes=this.cubes.filter(c=>!c.removed);
      this.chain+=removed; this.maxChain=Math.max(this.maxChain,this.chain); this.lastCapture=performance.now();
      this.effects.push({x:power.x,z:power.z,born:performance.now(),life:600,n:removed});
      this.hitFlash=.45; this.message=`ADVANTAGE BLAST · ${removed} CUBES`; sound('blast');
      say('GOBLIN',`${removed} cubes gone. we are technically a team.`);
    }
    capture(c) {
      const now=performance.now();
      c.removed=true; this.waveCleared++; this.cubesCleared++; this.attackResolved++;
      if(c.type==='F') {
        this.forbiddenCaught++; this.waveForbidden++; this.perfect=false; this.support-=2; this.score=Math.max(0,this.score-500);
        this.chain=0; this.message='FORBIDDEN CUBE · SUPPORT LOST'; this.marker=null; this.hitFlash=1; sound('error');
        say('PATCH','that one had a skull on it.');
      } else {
        this.chain++; this.maxChain=Math.max(this.maxChain,this.chain); this.lastCapture=now;
        const base=c.type==='A'?400:200;
        this.score+=base+Math.min(1000,(this.chain-1)*50);
        if(c.type==='A') { this.powers.push({x:c.x,z:c.z,born:now}); this.message='ADVANTAGE CUBE · GREEN TILE READY'; sound('power'); }
        else { this.message=this.chain>1?`CLEAN CATCH · CHAIN ×${this.chain}`:'CLEAN CATCH'; sound('clear'); }
        say('SPLAT',this.chain>2?'COMBO. someone screenshot this.':'clean catch. statistically impressive.');
        this.marker=null;
      }
      this.cubes=this.cubes.filter(x=>!x.removed);
      this.hitFlash=.3;
    }
    finishWave(now) {
      if(this.transitionAt) return;
      if(this.perfect && this.waveMissed===0 && this.waveForbidden===0 && this.waveCleared>0) {
        this.score+=1000+this.stage*250; this.grade=this.waveCleared>=this.waveRequired?'GENIUS':'PERFECT';
        this.message=`${this.grade} CLEAR · +${1000+this.stage*250}`; sound('perfect');
        say('WORM','clean board. suspicious.');
      } else {
        this.grade=this.waveCleared>0?'SURVIVED':'WORM';
        this.message=this.runMode==='attack'?'NEXT ROW INBOUND':'SET COMPLETE · KEEP MOVING';
      }
      this.transitionAt=now+1000;
    }
    advanceWave() {
      this.transitionAt=0;
      if(this.runMode==='attack') {
        if(this.attackResolved>=100) { this.finished=true; onGameEnd(this); }
        else { this.startWave(this.makeAttackRows().slice(0,1)); }
        return;
      }
      if(this.runMode==='practice') { this.finished=true; this.message='PATTERN COMPLETE'; onGameEnd(this); return; }
      this.setIndex++;
      if(this.setIndex>=4) {
        this.score+=Math.max(0,Math.floor(this.support))*75;
        this.stage++; this.beginStage();
        if(this.finished) onGameEnd(this);
      } else this.beginSet();
    }
    fail(reason) {
      this.failed=true; this.finished=true; this.message=reason; sound('hit'); onGameEnd(this);
    }
    move(dx,dz) {
      if(this.failed||this.finished||paused||!gameStarted) return;
      this.player.x=clamp(this.player.x+dx,0,this.width-1);
      this.player.z=clamp(this.player.z+dz,1,this.depth-2);
      sound('move');
    }
  }

  function say(who,text) {
    const p=document.createElement('p'); p.innerHTML=`<b>${escapeHtml(who)}</b><span>${escapeHtml(text)}</span>`;
    ui.chat.appendChild(p); while(ui.chat.children.length>3) ui.chat.firstElementChild.remove();
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function showToast(text,color) {
    ui.toast.textContent=text; ui.toast.style.borderColor=color||'var(--amber)'; ui.toast.style.color=color||'var(--amber)';
    ui.toast.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>ui.toast.classList.remove('show'),850);
  }
  function ensureAudio() {
    if(!soundOn) return null;
    try { if(!audioCtx) audioCtx=new (window.AudioContext||window.webkitAudioContext)(); if(audioCtx.state==='suspended') audioCtx.resume(); return audioCtx; } catch(e) { return null; }
  }
  function tone(freq,dur=.08,wave='sine',vol=.035,delay=0) {
    const ac=ensureAudio(); if(!ac) return;
    const o=ac.createOscillator(),g=ac.createGain(); o.type=wave; o.frequency.setValueAtTime(freq,ac.currentTime+delay);
    g.gain.setValueAtTime(.0001,ac.currentTime+delay); g.gain.exponentialRampToValueAtTime(vol,ac.currentTime+delay+.008); g.gain.exponentialRampToValueAtTime(.0001,ac.currentTime+delay+dur);
    o.connect(g);g.connect(ac.destination);o.start(ac.currentTime+delay);o.stop(ac.currentTime+delay+dur+.02);
  }
  function sound(kind) {
    if(!soundOn) return;
    const a={
      move:[[230,.035,'square',.01]],mark:[[430,.06,'sine',.03]],impact:[[110,.1,'triangle',.045]],
      tick:[[330,.045,'square',.016]],clear:[[620,.08,'triangle',.035],[820,.12,'sine',.025,.06]],
      power:[[540,.09,'triangle',.03],[760,.14,'sine',.035,.07]],blast:[[300,.16,'sawtooth',.035],[650,.18,'sine',.028,.08],[980,.18,'triangle',.025,.14]],
      perfect:[[523,.12,'triangle',.03],[659,.12,'triangle',.03,.1],[784,.2,'sine',.03,.2]],
      error:[[145,.12,'square',.025],[105,.18,'sawtooth',.025,.1]],hit:[[100,.21,'sawtooth',.05],[75,.26,'triangle',.04,.12]]
    }[kind]||[];
    for(const [f,d,w,v,delay=0] of a) tone(f,d,w,v,delay);
  }
  function onGameEnd(g) {
    if(mode==='duel') {
      const bothDone=games.every(x=>x.finished);
      if(bothDone) {
        const a=games[0],b=games[1];
        const winner=a.score===b.score?'TIE':a.score>b.score?'P1 WINS':'P2 WINS';
        showToast(winner, winner==='TIE'?'var(--amber)':'var(--cyan)');
        say('SYS',`${winner}. friendship remains under review.`);
        updateHall(a.score,`${winner} · ${seedValue}`);
      }
    } else {
      updateHall(g.score,`${g.runMode.toUpperCase()} · ${seedValue}`);
      if(g.failed) { showToast('RUN ENDED · '+g.score,'var(--red)'); say('SYS','the review board will be in touch.'); }
      else if(g.finished) { showToast(g.runMode==='attack'?'100 CUBE ATTACK COMPLETE':'CAMPAIGN CLEAR','var(--green)'); say('SYS','you are temporarily allowed to feel proud.'); }
    }
    refreshHUD();
  }
  function start(modeName, fromEditor=false) {
    if(modeName==='practice' && !fromEditor) { paused=true; ui.lab.showModal(); return; }
    mode=modeName; seedValue=(ui.seed.value.trim()||'MOAI-05').toUpperCase();
    speedMultiplier=Number($('#speedSelect').value)||1;
    ui.seed.value=seedValue; gameStarted=true; paused=false;
    ui.overlay.classList.add('hidden'); $('#pauseDialog').close?.();
    const opts={mode:modeName};
    games=modeName==='duel'?[new Board({...opts,player:1}),new Board({...opts,player:2})]:[new Board({...opts,player:1})];
    ui.mode.textContent=({story:'THE LONG SHIFT',duel:'FRIENDSLOP DUEL',attack:'100-CUBE ATTACK',practice:'WORM LAB'})[modeName]||modeName.toUpperCase();
    ui.chat.innerHTML=''; say('SYS',`seed ${seedValue} loaded. this is not a team-building exercise.`);
    say('PATCH',modeName==='duel'?'same cubes, separate boards. no alibis.':'remember: the green one is your friend.');
    lastNow=performance.now(); nextBotLine=lastNow+4500; updateModeButtons(modeName); refreshHUD();
    sound('power');
  }
  function updateModeButtons(modeName) { document.querySelectorAll('.mode-button').forEach(b=>b.classList.toggle('selected',b.dataset.start===modeName)); }
  function restart() { paused=false; start(mode,mode==='practice'); }
  function getPlayerInput(key) {
    if(mode==='duel') {
      const p1={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      const p2={a:[-1,0],d:[1,0],w:[0,-1],s:[0,1],A:[-1,0],D:[1,0],W:[0,-1],S:[0,1]};
      if(p1[key]) return [0,p1[key]]; if(p2[key]) return [1,p2[key]];
      return null;
    }
    const m={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1],a:[-1,0],d:[1,0],w:[0,-1],s:[0,1],A:[-1,0],D:[1,0],W:[0,-1],S:[0,1]};
    return m[key]?[0,m[key]]:null;
  }
  window.addEventListener('keydown',e=>{
    const key=e.key;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(key)) e.preventDefault();
    if(key==='Escape') { if(ui.pause.open) { ui.pause.close(); paused=false; } else if(gameStarted) pauseGame(); return; }
    if(key==='p'||key==='P') { if(gameStarted) pauseGame(); return; }
    if(key==='m'||key==='M') { soundOn=!soundOn; updateSoundButton(); showToast(soundOn?'SOUND ON':'SOUND OFF'); return; }
    if(!gameStarted||paused) return;
    const input=getPlayerInput(key);
    if(input) {
      const [idx,delta]=input; const k=`${idx}:${key}`; const now=performance.now();
      if(!e.repeat||now-(moveClock.get(k)||0)>115) { games[idx].move(delta[0],delta[1]); moveClock.set(k,now); }
      return;
    }
    const low=key.toLowerCase();
    if(mode==='duel') {
      if(key===' ') games[0]?.actionMark();
      if(key==='Shift') games[0]?.actionPower();
      if(low==='q') games[1]?.actionMark();
      if(low==='e') games[1]?.actionPower();
    } else {
      if(key===' ') games[0]?.actionMark();
      if(low==='e'||key==='Enter') games[0]?.actionPower();
    }
    refreshHUD();
  });
  function pauseGame() {
    if(!gameStarted||games.every(g=>g.finished)) return;
    paused=!paused;
    if(paused) ui.pause.showModal(); else ui.pause.close();
  }
  $('#restartRun').addEventListener('click',()=>{ui.pause.close();restart();});
  ui.pause.addEventListener('close',()=>{paused=false;});
  document.querySelectorAll('[data-start]').forEach(b=>b.addEventListener('click',()=>{let m=b.dataset.start;if(b.closest('#startOverlay')&&new URLSearchParams(location.search).get('mode')==='duel')m='duel';start(m);}));
  document.querySelectorAll('[data-dir]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();const d=b.dataset.dir, map={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};games[0]?.move(...map[d]);}));
  document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();if(b.dataset.action==='mark')games[0]?.actionMark();else games[0]?.actionPower();refreshHUD();}));
  $('#randomSeed').addEventListener('click',()=>{ui.seed.value=Math.random().toString(36).slice(2,8).toUpperCase();});
  $('#speedSelect').addEventListener('change',()=>{speedMultiplier=Number($('#speedSelect').value)||1;for(const g of games)g.interval=Math.max(430,(g.runMode==='attack'?760:1120-g.stage*40)/speedMultiplier);});
  $('#soundToggle').addEventListener('click',()=>{soundOn=!soundOn;updateSoundButton();if(soundOn)sound('mark');});
  function updateSoundButton(){ $('#soundToggle').textContent=soundOn?'SFX ON':'SFX OFF'; $('#soundToggle').classList.toggle('muted',!soundOn); }
  $('#shareRun').addEventListener('click',async()=>{
    const s=(ui.seed.value.trim()||'MOAI-05').toUpperCase();
    const link=`${location.origin}${location.pathname}?seed=${encodeURIComponent(s)}&mode=duel&speed=${encodeURIComponent($('#speedSelect').value)}`;
    try { await navigator.clipboard.writeText(link); showToast('DUEL LINK COPIED','var(--cyan)'); }
    catch { window.prompt('Copy this duel link',link); }
  });
  document.querySelectorAll('.mode-button').forEach(b=>b.addEventListener('mouseenter',()=>updateModeButtons(b.dataset.start)));
  document.querySelectorAll('.mode-button').forEach(b=>b.addEventListener('mouseleave',()=>updateModeButtons(mode)));
  window.addEventListener('blur',()=>{if(gameStarted&&!paused) pauseGame();});

  // Tiny in-browser pattern editor: 0 empty / 1 standard / 2 advantage / 3 forbidden.
  let editorData=Array.from({length:5},()=>Array(6).fill(0));
  function drawEditor() {
    ui.editor.innerHTML='';
    for(let z=0;z<5;z++) for(let x=0;x<6;x++) {
      const b=document.createElement('button');b.type='button';b.className='editor-cell';b.dataset.type=editorData[z][x];
      b.setAttribute('aria-label',`row ${z+1} lane ${x+1}: ${['empty','standard','advantage','forbidden'][editorData[z][x]]}`);
      b.addEventListener('click',()=>{editorData[z][x]=(editorData[z][x]+1)%4;b.dataset.type=editorData[z][x];});ui.editor.appendChild(b);
    }
  }
  drawEditor();
  $('#clearPattern').addEventListener('click',()=>{editorData=editorData.map(r=>r.map(()=>0));drawEditor();});
  $('#runPattern').addEventListener('click',()=>{
    customRows=editorData.map(r=>r.map(v=>v===1?'N':v===2?'A':v===3?'F':null));
    if(customRows.every(r=>r.every(x=>!x))) { showToast('PLACE AT LEAST ONE CUBE'); return; }
    ui.lab.close(); start('practice',true);
  });
  ui.lab.addEventListener('close',()=>{paused=false;});

  function updateHall(score,label) {
    try {
      const key='worm-league-scores';const arr=JSON.parse(localStorage.getItem(key)||'[]');
      arr.push({score:Math.floor(score),label:String(label).slice(0,34),date:new Date().toLocaleDateString()});
      arr.sort((a,b)=>b.score-a.score);const top=arr.slice(0,3);localStorage.setItem(key,JSON.stringify(top));renderHall(top);
    } catch(e) {}
  }
  function renderHall(data) {
    let arr=data;
    if(!arr) {try{arr=JSON.parse(localStorage.getItem('worm-league-scores')||'[]');}catch{arr=[];}}
    if(!arr.length){ui.hall.innerHTML='<li><b>---</b><span>no records yet</span></li>';return;}
    ui.hall.innerHTML=arr.map((r,i)=>`<li><b>${pad(i+1)} · ${fmtScore(r.score)}</b><span>${escapeHtml(r.label)}</span></li>`).join('');
  }
  renderHall();

  function refreshHUD() {
    if(!games.length) return;
    const g=games[0];
    ui.stage.textContent=`STAGE ${pad(g.stage+1)}`;
    ui.set.textContent=g.runMode==='attack'?`CUBE ${Math.min(g.attackResolved,100)} / 100`:g.runMode==='practice'?'CUSTOM PATTERN':`SET ${pad(g.setIndex+1)} / 04`;
    ui.timer.textContent=elapsedFmt(performance.now()-g.startTime);
    ui.state.textContent=g.finished?(g.failed?'FAILED':'COMPLETE'):paused?'PAUSED':g.marker?.hitId?'IMPACT WINDOW':'IN MOTION';
    ui.message.textContent=g.message;
    ui.clearance.textContent=pad(g.stage+1);
    ui.score.textContent=fmtScore(g.score);
    const denominator=Math.max(1,g.waveTotal*200+(g.stage+1)*1500);
    const iq=clamp(Math.floor((g.score/denominator)*999),0,999);
    ui.iq.textContent=pad(iq,3);
    ui.chain.textContent=`×${pad(g.chain)}`;
    const blocks=clamp(Math.ceil(g.support/4),0,6);ui.support.textContent='■'.repeat(blocks)+'□'.repeat(6-blocks);
    ui.progress.style.width=`${100*(g.runMode==='attack'?g.attackResolved/100:(g.stage+(g.setIndex/4))/9)}%`;
    ui.rank.textContent=iq>850?'GENIUS':iq>650?'ADEQUATE':iq>350?'MIDWIT':'WORM';
  }

  function resize() {
    const r=canvas.getBoundingClientRect(); dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.max(1,Math.floor(r.width*dpr));canvas.height=Math.max(1,Math.floor(r.height*dpr));
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  new ResizeObserver(resize).observe(canvas); resize();

  function polygon(c,points,fill,stroke,lineWidth=1) {
    c.beginPath();c.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)c.lineTo(points[i][0],points[i][1]);c.closePath();
    if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=lineWidth;c.stroke();}
  }
  function drawBackdrop(c,x,y,w,h,now) {
    const grad=c.createLinearGradient(x,y,x,y+h);grad.addColorStop(0,'#0a1421');grad.addColorStop(.56,'#0d1420');grad.addColorStop(1,'#141421');
    c.fillStyle=grad;c.fillRect(x,y,w,h);
    const horizon=y+h*.47;
    const glow=c.createRadialGradient(x+w*.5,horizon,2,x+w*.5,horizon,w*.56);glow.addColorStop(0,'#20304055');glow.addColorStop(1,'#0a0c12');c.fillStyle=glow;c.fillRect(x,y,w,h);
    c.strokeStyle='#35526926';c.lineWidth=1;
    for(let i=-12;i<=12;i++) { c.beginPath();c.moveTo(x+w/2+i*9,horizon);c.lineTo(x+w/2+i*w*.09,y+h);c.stroke(); }
    for(let i=0;i<10;i++){const t=i/10;const yy=horizon+(h-horizon)*t*t;c.beginPath();c.moveTo(x,yy);c.lineTo(x+w,yy);c.stroke();}
    c.fillStyle='#b8cedc';for(let i=0;i<48;i++){const sx=x+((i*177+31)%997)/997*w,sy=y+((i*73+19)%233)/233*(horizon-y);c.globalAlpha=.15+((i*13)%20)/100;c.fillRect(sx,sy,1,1);}c.globalAlpha=1;
    c.fillStyle='#718a9a';c.font='8px monospace';c.textAlign='left';c.fillText('WL/05 — GRID SYNCHRONIZED',x+12,y+h-10);
    c.textAlign='right';c.fillText('STABILITY: QUESTIONABLE',x+w-12,y+h-10);
  }
  function project(board,vp,x,z) {
    const W=vp.w,H=vp.h;
    const cx=vp.x+W*.5;
    const tileW=Math.min(W/(board.width+1.7),74);
    const near=H*.41, rowStep=Math.min(23,H/(board.depth+5));
    const scale=.58+(.42*(z+1)/board.depth);
    const sx=cx+(x-(board.width-1)/2)*tileW*scale;
    const sy=vp.y+near+(z-board.depth*.52)*rowStep;
    return {x:sx,y:sy,w:tileW*scale,d:tileW*.32*scale,rowStep};
  }
  function tileTop(c,p,fill,stroke) {
    const {x,y,w,d}=p;
    polygon(c,[[x,y-d],[x+w/2,y-d/2],[x,y],[x-w/2,y-d/2]],fill,stroke,1);
  }
  function drawCube(c,p,type,alpha=1) {
    const {x,y,w,d}=p;const h=w*.58;
    const col=type==='A'?'#76f2a2':type==='F'?'#2c2935':'#dfe7eb';
    const hi=type==='A'?'#c1ffd2':type==='F'?'#ff7180':'#ffffff';
    const side=type==='A'?'#238b60':type==='F'?'#181722':'#697987';
    c.save();c.globalAlpha=alpha;
    // shadow and three distinct faces create the original low-poly cube read without borrowed art.
    c.fillStyle='#02040a88';c.beginPath();c.ellipse(x,y+2,w*.48,d*.42,0,0,TAU);c.fill();
    polygon(c,[[x-w/2,y-d/2],[x,y],[x,y+h],[x-w/2,y+h-d/2]],type==='F'?'#211e2a':side,'#080b12',1);
    polygon(c,[[x,y],[x+w/2,y-d/2],[x+w/2,y+h-d],[x,y+h]],type==='F'?'#171720':type==='A'?'#31996b':'#8898a2','#080b12',1);
    polygon(c,[[x-w/2,y-d/2],[x,y-d],[x+w/2,y-d/2],[x,y]],type==='F'?'#3b2732':type==='A'?'#baffc9':'#f9fbf8',hi,1);
    c.strokeStyle=type==='F'?'#ff687b88':type==='A'?'#e4ffdf':'#bac4c9';c.lineWidth=.7;
    c.beginPath();c.moveTo(x,y-d);c.lineTo(x,y);c.lineTo(x+w/2,y-d/2);c.stroke();
    if(w>28) {
      c.fillStyle=type==='F'?'#ff7180':type==='A'?'#1b724d':'#506070';c.font=`bold ${Math.max(9,w*.23)}px monospace`;c.textAlign='center';c.textBaseline='middle';
      c.fillText(type==='N'?'·':type==='A'?'A':'×',x,y-d*.50);
    }
    c.restore();
  }
  function drawPlayer(c,p,playerNo,now,invulnerable) {
    const bob=Math.sin(now/100+playerNo)*2;const x=p.x,y=p.y;
    c.save();if(invulnerable&&Math.floor(now/90)%2===0)c.globalAlpha=.35;
    c.fillStyle='#01040aaa';c.beginPath();c.ellipse(x,y+3,12,5,0,0,TAU);c.fill();
    // Friendly little suit: wholly vector drawn.
    c.fillStyle=playerNo===1?'#ffc75a':'#5fe3dc';c.strokeStyle='#fff0c8';c.lineWidth=1.4;
    c.beginPath();c.roundRect(x-7,y-20+bob,14,18,5);c.fill();c.stroke();
    c.fillStyle='#101622';c.beginPath();c.roundRect(x-5,y-17+bob,10,7,3);c.fill();
    c.fillStyle='#aef7f1';c.beginPath();c.arc(x-2,y-14+bob,1,0,TAU);c.arc(x+2,y-14+bob,1,0,TAU);c.fill();
    c.strokeStyle=playerNo===1?'#ffc75a':'#5fe3dc';c.lineWidth=2;c.beginPath();c.moveTo(x-5,y-3+bob);c.lineTo(x-8,y+1+bob);c.moveTo(x+5,y-3+bob);c.lineTo(x+8,y+1+bob);c.stroke();
    c.restore();
  }
  function drawBoard(c,g,vp,now,playerNo=1) {
    const clip={x:vp.x,y:vp.y,w:vp.w,h:vp.h};c.save();c.beginPath();c.rect(clip.x,clip.y,clip.w,clip.h);c.clip();
    drawBackdrop(c,vp.x,vp.y,vp.w,vp.h,now);
    const floorZ=g.depth-1;
    // Perspective runway: farther rows first, each tile gets a lit rim.
    for(let z=0;z<g.depth;z++) {
      for(let x=0;x<g.width;x++) {
        const p=project(g,vp,x,z);const shade=((x+z)%2)?'#111b27':'#14202b';
        tileTop(c,p,shade,z===floorZ-1?'#698a8d':'#263949');
        if(g.marker&&g.marker.x===x&&g.marker.z===z) {
          const impact=g.marker.hitId&&now<g.marker.hitUntil;
          tileTop(c,p,impact?'#f4ba4380':'#49c9d780',impact?'#ffe69a':'#62f3e0');
          c.save();c.fillStyle=impact?'#ffe399':'#b4fff2';c.font='bold 9px monospace';c.textAlign='center';c.fillText(impact?'!':'×',p.x,p.y-p.d*.55);c.restore();
        }
        const pow=g.powers.find(q=>q.x===x&&q.z===z);
        if(pow) {
          tileTop(c,p,'#28623b9c','#95ff9f');
          c.save();c.fillStyle='#c2ffc8';c.font=`bold ${Math.max(8,p.w*.22)}px monospace`;c.textAlign='center';c.fillText('✳',p.x,p.y-p.d*.55);c.restore();
        }
      }
    }
    // Platform border, segmented support and lane marker.
    const left=project(g,vp,-.5,g.depth-1),right=project(g,vp,g.width-.5,g.depth-1);
    c.strokeStyle='#70d8c077';c.lineWidth=2;c.beginPath();c.moveTo(left.x,left.y-left.d/2);c.lineTo(right.x,right.y-right.d/2);c.stroke();
    c.fillStyle='#192331';c.fillRect(vp.x+6,vp.y+30,5,vp.h-55);
    const supportH=(vp.h-64)*clamp(g.support/g.maxSupport,0,1);c.fillStyle=g.support<8?'#ff536a':'#65e2ad';c.fillRect(vp.x+6,vp.y+vp.h-24-supportH,5,supportH);
    c.fillStyle='#8b9fb0';c.font='7px monospace';c.textAlign='left';c.fillText('SUP',vp.x+15,vp.y+vp.h-29);
    // Draw cubes far-to-near so foreground faces overlap correctly.
    const phase=clamp((now-g.lastStep)/g.interval,0,1);
    const sorted=g.cubes.slice().sort((a,b)=>a.z-b.z||a.x-b.x);
    for(const cube of sorted) {
      const z=clamp(cube.prevZ+(cube.z-cube.prevZ)*phase,-.2,g.depth-.2);
      const p=project(g,vp,cube.x,z);drawCube(c,p,cube.type);
    }
    // Softly animated blast rings.
    g.effects=g.effects.filter(e=>now-e.born<e.life);
    for(const e of g.effects) {
      const p=project(g,vp,e.x,e.z);const t=(now-e.born)/e.life;
      c.save();c.globalAlpha=1-t;c.strokeStyle='#a6ffad';c.lineWidth=2+3*t;c.beginPath();c.ellipse(p.x,p.y-p.d/2,p.w*(.5+t*1.8),p.d*(.5+t*1.8),0,0,TAU);c.stroke();c.restore();
    }
    const pp=project(g,vp,g.player.x,g.player.z);drawPlayer(c,pp,playerNo,now,now<g.invulnerableUntil);
    // In-frame marks / duel labels.
    c.fillStyle='#bed2dd';c.font='8px monospace';c.textAlign='center';
    if(mode==='duel') c.fillText(playerNo===1?'P1 · ARROWS / SPACE / SHIFT':'P2 · WASD / Q / E',vp.x+vp.w/2,vp.y+20);
    if(g.failed||g.finished) {
      c.fillStyle='#060812b5';c.fillRect(vp.x,vp.y+vp.h*.35,vp.w,vp.h*.26);
      c.fillStyle=g.failed?'#ff6579':'#b0ffc5';c.font=`900 ${Math.max(20,Math.min(32,vp.w*.055))}px sans-serif`;c.fillText(g.failed?'SHIFT TERMINATED':g.runMode==='practice'?'PATTERN COMPLETE':'CLEARANCE COMPLETE',vp.x+vp.w/2,vp.y+vp.h*.48);
      c.fillStyle='#d1d5db';c.font='10px monospace';c.fillText(`SCORE ${fmtScore(g.score)}  ·  CLICK A MODE TO RUN AGAIN`,vp.x+vp.w/2,vp.y+vp.h*.54);
    }
    c.restore();
  }
  function render(now) {
    const rect=canvas.getBoundingClientRect(),scaleX=rect.width/WORLD.w,scaleY=rect.height/WORLD.h;
    // Canvas coordinates are CSS pixels: set a virtual coordinate transform based on current screen size.
    ctx.setTransform(dpr*scaleX,0,0,dpr*scaleY,0,0);
    ctx.fillStyle='#070a11';ctx.fillRect(0,0,WORLD.w,WORLD.h);
    if(games.length) {
      if(mode==='duel') {
        const gutter=7, half=(WORLD.w-gutter)/2;
        drawBoard(ctx,games[0],{x:0,y:0,w:half,h:WORLD.h},now,1);
        ctx.fillStyle='#101722';ctx.fillRect(half,0,gutter,WORLD.h);
        drawBoard(ctx,games[1],{x:half+gutter,y:0,w:half,h:WORLD.h},now,2);
      } else drawBoard(ctx,games[0],{x:0,y:0,w:WORLD.w,h:WORLD.h},now,1);
      if(flash>0){ctx.fillStyle=`rgba(255,65,85,${flash*.10})`;ctx.fillRect(0,0,WORLD.w,WORLD.h);flash*=.88;}
    } else {
      const demo={width:6,depth:15,support:24,maxSupport:24,player:{x:3,z:12},cubes:[],pending:[],powers:[],effects:[],lastStep:now,interval:1000,marker:null};
      for(let z=0;z<5;z++)for(let x=0;x<6;x++)if((x*7+z*11)%4!==1) demo.cubes.push({id:z*6+x,x,z:z+1,prevZ:z,type:(x+z)%13===0?'A':(x+z)%17===0?'F':'N'});
      drawBoard(ctx,demo,{x:0,y:0,w:WORLD.w,h:WORLD.h},now,1);
    }
  }
  function frame(now) {
    if(gameStarted&&!paused) {
      for(const g of games) g.currentStep(now);
      if(games[0] && now-games[0].lastCapture>4500 && games[0].chain) games[0].chain=0;
      if(now>nextBotLine && !games.every(g=>g.finished)) {
        const lines=[['GOBLIN','who gave the cubes lane priority?'],['PATCH','we are one missed catch from a performance review.'],['SPLAT','I can clear any cube except the one directly ahead.'],['WORM','the grid is moving. I had assumed it was metaphorical.'],['SYS','team morale: mostly intact.']];
        const line=lines[Math.floor(Math.random()*lines.length)];say(line[0],line[1]);nextBotLine=now+7000+Math.random()*4000;
      }
      refreshHUD();
    }
    render(now);requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const params=new URLSearchParams(location.search);
  if(params.has('seed')) ui.seed.value=params.get('seed').slice(0,12).toUpperCase();
  if(['0.78','1','1.28'].includes(params.get('speed'))) $('#speedSelect').value=params.get('speed');
  if(params.get('mode')==='duel') {updateModeButtons('duel');ui.mode.textContent='FRIENDSLOP DUEL';}
})();
