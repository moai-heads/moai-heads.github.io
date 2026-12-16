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

  const sceneCanvas=document.createElement('canvas');sceneCanvas.width=640;sceneCanvas.height=350;
  const sceneCtx=sceneCanvas.getContext('2d',{alpha:false});sceneCtx.imageSmoothingEnabled=false;
  function resize() {
    const r=canvas.getBoundingClientRect(); dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.max(1,Math.floor(r.width*dpr));canvas.height=Math.max(1,Math.floor(r.height*dpr));
    ctx.setTransform(1,0,0,1,0,0);ctx.imageSmoothingEnabled=false;
  }
  new ResizeObserver(resize).observe(canvas); resize();

  function polygon(c,points,fill,stroke,lineWidth=1) {
    c.beginPath();c.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)c.lineTo(points[i][0],points[i][1]);c.closePath();
    if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=lineWidth;c.stroke();}
  }
  function drawBackdrop(c,x,y,w,h,now) {
    // A quiet, empty void rather than the old neon arcade grid: the cube field is the star.
    const sky=c.createLinearGradient(0,y,0,y+h);
    sky.addColorStop(0,'#080a0d');sky.addColorStop(.27,'#141619');sky.addColorStop(.48,'#555653');
    sky.addColorStop(.57,'#292b2c');sky.addColorStop(1,'#08090b');
    c.fillStyle=sky;c.fillRect(x,y,w,h);
    const horizon=y+h*.34;
    const fog=c.createRadialGradient(x+w*.5,horizon,0,x+w*.5,horizon,w*.55);
    fog.addColorStop(0,'rgba(207,205,190,.34)');fog.addColorStop(.33,'rgba(134,135,130,.18)');fog.addColorStop(1,'rgba(6,7,9,0)');
    c.fillStyle=fog;c.fillRect(x,y,w,h*.72);
    // Soft distance haze and restrained analog grain; no borrowed textures or assets.
    c.fillStyle='rgba(220,220,207,.17)';c.fillRect(x,y+h*.335,w,1.5);
    for(let i=0;i<34;i++) {
      const px=x+((i*173+47)%997)/997*w;
      const py=y+((i*71+13)%271)/271*h*.44;
      c.globalAlpha=.035+((i*11)%5)*.012;c.fillStyle=i%3?'#e4e0d3':'#17191a';c.fillRect(px,py,2,2);
    }
    c.globalAlpha=1;
    const vignette=c.createRadialGradient(x+w*.5,y+h*.42,w*.12,x+w*.5,y+h*.45,w*.7);
    vignette.addColorStop(.45,'rgba(0,0,0,0)');vignette.addColorStop(1,'rgba(0,0,0,.42)');
    c.fillStyle=vignette;c.fillRect(x,y,w,h);
  }
  function project(board,vp,x,z) {
    const t=clamp((z+.5)/board.depth,0,1);
    const perspective=.34+.76*t;
    const tileW=Math.min(126,(vp.w/(board.width+1))*1.12);
    const horizon=vp.y+vp.h*.315;
    const floorBottom=vp.y+vp.h*.915;
    const sy=horizon+Math.pow(t,1.43)*(floorBottom-horizon);
    const sx=vp.x+vp.w*.5+(x-(board.width-1)*.5)*tileW*perspective;
    return {x:sx,y:sy,w:tileW*perspective,scale:perspective,t};
  }
  function floorCell(c,board,vp,x,z,fill,stroke='#5b5b56') {
    const a=project(board,vp,x-.5,z-.5),b=project(board,vp,x+.5,z-.5);
    const d=project(board,vp,x-.5,z+.5),e=project(board,vp,x+.5,z+.5);
    polygon(c,[[a.x,a.y],[b.x,b.y],[e.x,e.y],[d.x,d.y]],fill,stroke,.85);
    // A tiny inset highlight gives each slab a crisp PS1-era polygon edge.
    c.strokeStyle='rgba(229,225,210,.12)';c.lineWidth=.65;
    c.beginPath();c.moveTo(a.x+1,a.y+1);c.lineTo(b.x-1,b.y+1);c.stroke();
  }
  function drawCube(c,board,vp,x,z,type,alpha=1) {
    const a=project(board,vp,x-.47,z-.47),b=project(board,vp,x+.47,z-.47);
    const d=project(board,vp,x-.47,z+.47),e=project(board,vp,x+.47,z+.47);
    const center=project(board,vp,x,z),w=(b.x-a.x),h=Math.max(12,w*.61);
    const topA={x:a.x,y:a.y-h},topB={x:b.x,y:b.y-h},topD={x:d.x,y:d.y-h},topE={x:e.x,y:e.y-h};
    const palette=type==='A'
      ? {top:'#b9c69d',front:'#748267',side:'#515c47',edge:'#dbe2c4',mark:'#47533e'}
      : type==='F'
      ? {top:'#4b4945',front:'#292725',side:'#19191a',edge:'#9c6259',mark:'#c17467'}
      : {top:'#d8d6cd',front:'#777873',side:'#515253',edge:'#f0eee4',mark:'#5d5d58'};
    c.save();c.globalAlpha=alpha;
    c.fillStyle='rgba(0,0,0,.5)';c.beginPath();c.ellipse(center.x,center.y+2,w*.43,Math.max(3,(e.y-b.y)*.48),0,0,TAU);c.fill();
    // Hard-edged extruded faces, lit from the upper left.
    const frontGrad=c.createLinearGradient(0,topD.y,0,d.y);frontGrad.addColorStop(0,palette.front);frontGrad.addColorStop(1,type==='N'?'#4b4d4d':type==='A'?'#46513e':'#171719');
    polygon(c,[[d.x,d.y],[e.x,e.y],[topE.x,topE.y],[topD.x,topD.y]],frontGrad,'#101112',1.2);
    const sideGrad=c.createLinearGradient(b.x,0,e.x,0);sideGrad.addColorStop(0,palette.side);sideGrad.addColorStop(1,type==='N'?'#333536':type==='A'?'#30382c':'#111214');
    polygon(c,[[b.x,b.y],[e.x,e.y],[topE.x,topE.y],[topB.x,topB.y]],sideGrad,'#101112',1.2);
    polygon(c,[[topA.x,topA.y],[topB.x,topB.y],[topE.x,topE.y],[topD.x,topD.y]],palette.top,palette.edge,1.2);
    c.strokeStyle='rgba(255,255,245,.3)';c.lineWidth=.7;c.beginPath();c.moveTo(topA.x,topA.y);c.lineTo(topB.x,topB.y);c.stroke();
    // Small engraved face mark, purely geometric and drawn from scratch.
    c.strokeStyle=palette.mark;c.lineWidth=Math.max(.8,w*.012);
    const s=Math.max(3,w*.075);c.beginPath();c.moveTo(center.x-s,center.y-h*.68);c.lineTo(center.x,center.y-h*.76);c.lineTo(center.x+s,center.y-h*.68);c.lineTo(center.x,center.y-h*.60);c.closePath();c.stroke();
    if(type==='A') {c.fillStyle='#dce6c1';c.beginPath();c.arc(center.x,center.y-h*.68,Math.max(1.4,w*.018),0,TAU);c.fill();}
    if(type==='F') {c.strokeStyle='#cc8b7b';c.lineWidth=1.4;c.beginPath();c.moveTo(center.x-w*.11,center.y-h*.67);c.lineTo(center.x+w*.11,center.y-h*.67);c.stroke();}
    c.restore();
  }
  function drawPlayer(c,p,playerNo,now,invulnerable) {
    const s=p.scale,tw=p.w,bob=Math.sin(now/110+playerNo)*1.6*s,x=p.x,y=p.y;
    c.save();if(invulnerable&&Math.floor(now/90)%2===0)c.globalAlpha=.35;
    c.fillStyle='rgba(0,0,0,.65)';c.beginPath();c.ellipse(x,y+2,tw*.27,tw*.09,0,0,TAU);c.fill();
    const tint=playerNo===1?'#b69c74':'#829ba0';
    // A little low-poly runner, not a mascot suit: boots, split legs, angular coat and square head.
    c.fillStyle='#17191b';polygon(c,[[x-tw*.13,y-2],[x-tw*.02,y-2],[x-tw*.06,y+tw*.16],[x-tw*.19,y+tw*.16]],'#17191b','#060708',.8);
    polygon(c,[[x+tw*.02,y-2],[x+tw*.13,y-2],[x+tw*.19,y+tw*.16],[x+tw*.06,y+tw*.16]],'#202224','#060708',.8);
    polygon(c,[[x-tw*.21,y+tw*.15],[x-tw*.045,y+tw*.15],[x-tw*.025,y+tw*.2],[x-tw*.24,y+tw*.2]],'#090a0b','#55544d',.7);
    polygon(c,[[x+tw*.04,y+tw*.15],[x+tw*.2,y+tw*.15],[x+tw*.25,y+tw*.2],[x+tw*.045,y+tw*.2]],'#090a0b','#55544d',.7);
    const bodyTop=y-tw*.55+bob,bodyBottom=y-tw*.04+bob;
    polygon(c,[[x-tw*.2,bodyTop+tw*.1],[x+tw*.19,bodyTop],[x+tw*.15,bodyBottom],[x-tw*.15,bodyBottom]],'#292b2d','#090a0b',1);
    polygon(c,[[x-tw*.2,bodyTop+tw*.1],[x-tw*.3,bodyTop+tw*.2],[x-tw*.26,bodyBottom-tw*.03],[x-tw*.14,bodyBottom]],'#1c1e20','#08090a',.8);
    polygon(c,[[x+tw*.17,bodyTop+tw*.03],[x+tw*.28,bodyTop+tw*.2],[x+tw*.23,bodyBottom-tw*.04],[x+tw*.13,bodyBottom]],'#1b1d1e','#08090a',.8);
    c.fillStyle=tint;c.fillRect(x-tw*.13,bodyTop+tw*.23,tw*.23,Math.max(1,tw*.035));
    const head=tw*.18;
    polygon(c,[[x-head*.52,bodyTop-head*.05],[x+head*.48,bodyTop-head*.05],[x+head*.42,bodyTop+head*.78],[x-head*.46,bodyTop+head*.78]],'#bcb5a4','#252523',.8);
    c.fillStyle='#242424';c.fillRect(x+head*.14,bodyTop+head*.24,Math.max(1,head*.1),Math.max(1,head*.1));
    c.restore();
  }
  function drawBoard(c,g,vp,now,playerNo=1) {
    c.save();c.beginPath();c.rect(vp.x,vp.y,vp.w,vp.h);c.clip();
    drawBackdrop(c,vp.x,vp.y,vp.w,vp.h,now);
    const farL=project(g,vp,-.5,-.5),farR=project(g,vp,g.width-.5,-.5);
    const nearL=project(g,vp,-.5,g.depth-.5),nearR=project(g,vp,g.width-.5,g.depth-.5);
    polygon(c,[[farL.x,farL.y],[farR.x,farR.y],[nearR.x,nearR.y],[nearL.x,nearL.y]],'#161819','#7c7c73',1);
    // Receding, tiled stone runway; distance haze softens the far rows.
    for(let z=0;z<g.depth;z++) for(let x=0;x<g.width;x++) {
      const t=(z+.5)/g.depth, mix=Math.min(.28,(1-t)*.25);
      const base=((x+z)&1)?[34,35,35]:[41,42,41];
      const shade=base.map(v=>Math.round(v+mix*92));
      floorCell(c,g,vp,x,z,`rgb(${shade[0]},${shade[1]},${shade[2]})`,z===g.depth-1?'#a2a195':'#575953');
      if(g.marker&&g.marker.x===x&&g.marker.z===z) {
        const impact=g.marker.hitId&&now<g.marker.hitUntil;
        const p=project(g,vp,x,z);const q=project(g,vp,x+.48,z+.48),r=project(g,vp,x-.48,z-.48);
        c.save();c.globalAlpha=impact?.9:.65;
        c.strokeStyle=impact?'#e8dfb4':'#d1d1c2';c.lineWidth=Math.max(1,p.w*.025);
        c.beginPath();c.moveTo(r.x,r.y);c.lineTo(q.x,q.y);c.moveTo(q.x, r.y);c.lineTo(r.x,q.y);c.stroke();
        c.restore();
      }
      const pow=g.powers.find(q=>q.x===x&&q.z===z);
      if(pow) {
        floorCell(c,g,vp,x,z,'#617055','#d6d4ba');
        const p=project(g,vp,x,z);c.save();c.strokeStyle='#e2e3cd';c.lineWidth=Math.max(1,p.w*.025);
        c.beginPath();c.arc(p.x,p.y,p.w*.18,0,TAU);c.stroke();c.restore();
      }
    }
    // Thick bevel on the incoming edge and slim rails make the perspective legible.
    c.strokeStyle='#b7b5a8';c.lineWidth=2.5;c.beginPath();c.moveTo(nearL.x,nearL.y);c.lineTo(nearR.x,nearR.y);c.stroke();
    c.strokeStyle='rgba(215,211,194,.48)';c.lineWidth=1.25;c.beginPath();c.moveTo(farL.x,farL.y);c.lineTo(nearL.x,nearL.y);c.moveTo(farR.x,farR.y);c.lineTo(nearR.x,nearR.y);c.stroke();
    // A compact support meter is still part of this game's rules, but stays outside the scene's focal point.
    c.fillStyle='#070809';c.fillRect(vp.x+13,vp.y+52,5,vp.h-92);
    const supportH=(vp.h-100)*clamp(g.support/g.maxSupport,0,1);c.fillStyle=g.support<8?'#a75d54':'#a6ad91';c.fillRect(vp.x+13,vp.y+vp.h-40-supportH,5,supportH);
    c.fillStyle='#c1c1b6';c.font='8px monospace';c.textAlign='left';c.fillText('SUP',vp.x+22,vp.y+vp.h-39);
    const phase=clamp((now-g.lastStep)/g.interval,0,1);
    const sorted=g.cubes.slice().sort((a,b)=>a.z-b.z||a.x-b.x);
    for(const cube of sorted) {
      const z=clamp(cube.prevZ+(cube.z-cube.prevZ)*phase,-.2,g.depth-.2);
      drawCube(c,g,vp,cube.x,z,cube.type);
    }
    g.effects=g.effects.filter(e=>now-e.born<e.life);
    for(const e of g.effects) {
      const p=project(g,vp,e.x,e.z),t=(now-e.born)/e.life;
      c.save();c.globalAlpha=1-t;c.strokeStyle='#e7e2ce';c.lineWidth=2+3*t;c.beginPath();c.ellipse(p.x,p.y,p.w*(.48+t*1.3),p.w*(.12+t*.35),0,0,TAU);c.stroke();c.restore();
    }
    const pp=project(g,vp,g.player.x,g.player.z);drawPlayer(c,pp,playerNo,now,now<g.invulnerableUntil);
    c.fillStyle='#e0ddd1';c.font='8px monospace';c.textAlign='center';
    if(mode==='duel') c.fillText(playerNo===1?'P1 / ARROWS':'P2 / WASD',vp.x+vp.w/2,vp.y+20);
    if(g.failed||g.finished) {
      c.fillStyle='#090a0bd9';c.fillRect(vp.x,vp.y+vp.h*.35,vp.w,vp.h*.26);
      c.fillStyle=g.failed?'#d07d72':'#d8d5c7';c.font=`900 ${Math.max(20,Math.min(32,vp.w*.055))}px sans-serif`;c.fillText(g.failed?'SHIFT TERMINATED':g.runMode==='practice'?'PATTERN COMPLETE':'CLEARANCE COMPLETE',vp.x+vp.w/2,vp.y+vp.h*.48);
      c.fillStyle='#e2dfd4';c.font='10px monospace';c.fillText(`SCORE ${fmtScore(g.score)}  ·  CLICK A MODE TO RUN AGAIN`,vp.x+vp.w/2,vp.y+vp.h*.54);
    }
    c.restore();
  }
  function render(now) {
    // Render at a modest fixed framebuffer, then scale without smoothing for a late-90s console feel.
    sceneCtx.setTransform(.5,0,0,.5,0,0);
    sceneCtx.fillStyle='#070809';sceneCtx.fillRect(0,0,WORLD.w,WORLD.h);
    if(games.length) {
      if(mode==='duel') {
        const gutter=7, half=(WORLD.w-gutter)/2;
        drawBoard(sceneCtx,games[0],{x:0,y:0,w:half,h:WORLD.h},now,1);
        sceneCtx.fillStyle='#101112';sceneCtx.fillRect(half,0,gutter,WORLD.h);
        drawBoard(sceneCtx,games[1],{x:half+gutter,y:0,w:half,h:WORLD.h},now,2);
      } else drawBoard(sceneCtx,games[0],{x:0,y:0,w:WORLD.w,h:WORLD.h},now,1);
      if(flash>0){sceneCtx.fillStyle=`rgba(206,90,77,${flash*.10})`;sceneCtx.fillRect(0,0,WORLD.w,WORLD.h);flash*=.88;}
    } else {
      const demo={width:6,depth:15,support:24,maxSupport:24,player:{x:3,z:12},cubes:[],pending:[],powers:[],effects:[],lastStep:now,interval:1000,marker:null};
      for(let z=0;z<5;z++)for(let x=0;x<6;x++)if((x*7+z*11)%4!==1) demo.cubes.push({id:z*6+x,x,z:z+1,prevZ:z,type:(x+z)%13===0?'A':(x+z)%17===0?'F':'N'});
      drawBoard(sceneCtx,demo,{x:0,y:0,w:WORLD.w,h:WORLD.h},now,1);
    }
    ctx.setTransform(1,0,0,1,0,0);ctx.imageSmoothingEnabled=false;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(sceneCanvas,0,0,canvas.width,canvas.height);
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
