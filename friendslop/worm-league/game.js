(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const canvas = $('#game');
  const ui = {
    overlay: $('#startOverlay'), toast: $('#toast'), stage: $('#hudStage'), set: $('#hudSet'),
    timer: $('#hudTimer'), state: $('#hudState'), message: $('#screenMessage'), mode: $('#modeName'),
    clearance: $('#clearanceNum'), score: $('#scoreVal'), iq: $('#iqVal'), chain: $('#chainVal'),
    support: $('#supportVal'), progress: $('#stageProgress'), rank: $('#rankChip'), chat: $('#chatFeed'),
    hall: $('#highScores'), seed: $('#seedInput'), lab: $('#labDialog'), pause: $('#pauseDialog'),
    editor: $('#editorGrid'), result: $('#sceneResult')
  };
  const COLORS = { N:'#e5edf1', A:'#76f2a2', F:'#ff5268' };
  let games = [];
  let mode = 'story';
  let paused = false;
  let gameStarted = false;
  let seedValue = 'MOAI-05';
  let lastNow = performance.now();
  const heldMovement = new Map();
  const touchMovement = new Map();
  let lastFrameAt = performance.now();
  let toastTimer = 0;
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
      this.player = { x:1, z:12, vx:0, vz:0, falling:null }; this.moveInput={x:0,z:0}; this.cubes = []; this.pending = []; this.marker = null; this.powers=[];
      this.collapsedRows=0; this.floorFalls=[]; this.blackBoxesDestroyed=0;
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
      this.collapsedRows=0; this.floorFalls=[]; this.blackBoxesDestroyed=0;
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
      this.player={x:Math.floor(this.width/2),z:this.depth-3,vx:0,vz:0,falling:null};
      this.moveInput={x:0,z:0};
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
        const c={id:++this.serial,x,z:0,prevZ:0,type,born:performance.now(),landAt:0,fall:0,rollTurns:0,prevRollTurns:0,arrivalPending:false};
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
      // Resolve arrivals from the previous step only now: their 90-degree roll has
      // had the full interval to finish, so a player can still dodge mid-animation.
      this.resolveCrossings(now);
      this.cubes=this.cubes.filter(c=>!c.removed);
      if(this.support<=0) { this.fail('THE PLATFORM HAS GIVEN UP ON YOU'); return; }
      if(this.runMode==='attack' && this.attackResolved>=100 && !this.pending.length && !this.cubes.length) {
        this.finished=true; this.message=`ATTACK REVIEW · ${this.cubesCleared} CLEAN CATCHES`; onGameEnd(this); return;
      }
      if(!this.pending.length && !this.cubes.length) { this.finishWave(now); return; }
      this.lastStep=now;
      for(const c of this.cubes) {
        c.prevZ=c.z; c.prevRollTurns=c.rollTurns||0; c.z += 1; c.rollTurns=c.prevRollTurns+1; c.arrivalPending=true;
      }
      if(this.pending.length) this.spawnRow(this.pending.shift());
    }
    resolveCrossings(now) {
      for(const c of this.cubes) {
        if(!c.arrivalPending) continue;
        c.arrivalPending=false;
        if(c.z>=this.depth-1) {
          c.removed=true; this.attackResolved++;
          if(c.type==='F') { this.score+=20; this.collapseNextFloorRow(now); continue; }
          this.cubesMissed++; this.waveMissed++; this.perfect=false; this.chain=0;
          if(this.runMode!=='practice') {
            this.support-=1/Math.max(1,this.width-1);
            if(Math.floor(this.support)<Math.floor(this.support+1/Math.max(1,this.width-1))) {
              this.message='PLATFORM ROW LOST'; sound('error'); say('GOBLIN','there goes the house deposit.');
            }
          }
          continue;
        }
        if(!this.player.falling && Math.round(c.z)===Math.floor(this.player.z+.5) && c.x===Math.floor(this.player.x+.5)) this.hitPlayer(c,now);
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
      this.player={x:(Math.floor(this.player.x+.5)+1)%this.width,z:this.depth-3,vx:0,vz:0,falling:null};
      this.moveInput={x:0,z:0};
      if(this.marker && this.marker.x===c.x && this.marker.z===c.z) this.marker=null;
    }
    actionMark() {
      if(this.failed||this.finished||this.player.falling) return;
      const p=this.player;
      this.marker={x:Math.floor(p.x+.5),z:Math.floor(p.z+.5),placed:performance.now()};
      this.message='CELL MARKED · PRESS Q AGAIN TO ACTIVATE'; sound('mark');
    }
    actionMarkOrActivate() {
      if(this.failed||this.finished||this.player.falling) return;
      if(this.marker) this.actionActivate();
      else this.actionMark();
    }
    actionActivate() {
      if(this.failed||this.finished||this.player.falling) return;
      if(!this.marker) { this.message='NO CELL MARKED'; sound('tick'); return; }
      this.activateMark();
    }
    collapseNextFloorRow(now=performance.now()) {
      if(this.collapsedRows>=this.depth) return null;
      const z=this.collapsedRows++, life=900;
      this.floorFalls.push({z,born:now,life});
      // The whole transverse row drops as blocks. If the operator is standing on it,
      // carry them with the falling tiles and let the fall finish before ending the run.
      if(!this.player.falling && Math.floor(this.player.z+.5)===z) this.player.falling={z,born:now,life};
      return z;
    }
    destroyBlackBox(c) {
      c.removed=true;
      this.blackBoxesDestroyed++;
      this.waveCleared++; this.cubesCleared++; this.attackResolved++;
      this.score+=150+25*this.chain;
      return this.collapseNextFloorRow();
    }
    activateMark() {
      if(!this.marker) return;
      const mark=this.marker;
      const targets=this.cubes.filter(c=>!c.removed&&c.x===mark.x&&c.z===mark.z);
      this.marker=null;
      if(!targets.length) {
        this.message='EMPTY MARK · NOTHING TO CLEAR'; sound('tick'); return;
      }
      let blackBoxes=0;
      for(const cube of targets) {
        if(cube.type==='F') { this.destroyBlackBox(cube); blackBoxes++; }
        else this.capture(cube);
      }
      this.cubes=this.cubes.filter(c=>!c.removed);
      this.effects.push({x:mark.x,z:mark.z,born:performance.now(),life:600,n:targets.length});
      this.message=blackBoxes?`BLACK BOX DETONATED · ${blackBoxes} FLOOR ROW${blackBoxes===1?'':'S'} COLLAPSED`:`CELL ACTIVATED · ${targets.length} CUBE${targets.length===1?'':'S'} CLEARED`;
      this.hitFlash=blackBoxes?.55:.3;
      sound(blackBoxes?'blast':'clear');
    }
    powerTargets(marks) {
      const hit=new Map();
      for(const c of this.cubes) {
        if(c.removed) continue;
        const cz=Math.round(c.z);
        if(marks.some(q=>Math.abs(c.x-q.x)<=1&&Math.abs(cz-q.z)<=1&&(c.x!==q.x||cz!==q.z))) hit.set(c.id,c);
      }
      return [...hit.values()];
    }
    detonatePowers(marks,label) {
      const targets=this.powerTargets(marks);
      const now=performance.now();
      for(const mark of marks) this.effects.push({x:mark.x,z:mark.z,born:now,life:650,n:targets.length});
      if(!targets.length) { this.message='GREEN MARKS DETONATED · NO NEIGHBOURS HIT'; sound('blast'); return; }
      let removed=0,blackBoxes=0;
      for(const c of targets) {
        removed++;
        if(c.type==='F') {
          blackBoxes++;
          this.destroyBlackBox(c);
        } else {
          c.removed=true;
          this.waveCleared++; this.cubesCleared++; this.attackResolved++;
          this.score+=150+25*this.chain;
        }
        if(c.type==='A') this.powers.push({x:c.x,z:c.z,born:now});
      }
      this.cubes=this.cubes.filter(c=>!c.removed);
      this.chain+=removed; this.maxChain=Math.max(this.maxChain,this.chain); this.lastCapture=now;
      this.hitFlash=.45;
      this.message=`${label} · ${removed} CUBE${removed===1?'':'S'}${blackBoxes?` · ${blackBoxes} FLOOR ROW${blackBoxes===1?'':'S'} COLLAPSED`:''}`;
      sound('blast');
      say('GOBLIN',`${removed} neighbouring cubes gone${blackBoxes?`; ${blackBoxes} black box${blackBoxes===1?'':'es'} dropped floor rows`:''}. green workplace initiative.`);
    }
    actionPower() {
      if(this.failed||this.finished||this.player.falling) return;
      const p=this.player;
      const i=this.powers.findIndex(q=>q.x===Math.floor(p.x+.5)&&q.z===Math.floor(p.z+.5));
      if(i<0) { this.message='NO ADVANTAGE TILE HERE'; sound('error'); return; }
      const power=this.powers[i];
      if(!this.powerTargets([power]).length) { this.message='BLAST ARMED · WAIT FOR NEIGHBOURS'; sound('tick'); return; }
      this.powers.splice(i,1);
      this.detonatePowers([power],'ADVANTAGE BLAST');
    }
    actionAllPowers() {
      if(this.failed||this.finished||this.player.falling) return;
      if(!this.powers.length) { this.message='NO GREEN MARKS TO DETONATE'; sound('error'); return; }
      const marks=this.powers.slice();
      // W always consumes every green mark; an empty blast still flashes and disappears.
      this.powers=[];
      this.detonatePowers(marks,'GREEN CHAIN BURST');
    }
    capture(c) {
      const now=performance.now();
      c.removed=true; this.waveCleared++; this.cubesCleared++; this.attackResolved++;
      if(c.type==='F') {
        this.forbiddenCaught++; this.waveForbidden++; this.perfect=false; this.support-=2; this.score=Math.max(0,this.score-500);
        this.chain=0; this.message='FORBIDDEN CUBE · SUPPORT LOST'; this.marker=null; this.hitFlash=1; sound('error');
        say('PATCH','that one had a skull on it. mark or splash it instead.');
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
    setMoveInput(x,z) {
      const length=Math.hypot(x,z)||1;
      this.moveInput={x:x/length,z:z/length};
    }
    updatePlayer(now,dt) {
      const p=this.player;
      if(p.falling) {
        p.vx=0; p.vz=0;
        if(now-p.falling.born>=p.falling.life) this.fail('FLOOR COLLAPSED UNDER OPERATOR');
        return;
      }
      if(this.failed||this.finished||paused) return;
      const input=this.moveInput||{x:0,z:0};
      const speed=5.2, accelerating=Math.abs(input.x)+Math.abs(input.z)>0;
      const blend=1-Math.exp(-dt/(accelerating?35:75));
      p.vx+=(input.x*speed-p.vx)*blend;
      p.vz+=(input.z*speed-p.vz)*blend;
      const nextX=clamp(p.x+p.vx*dt/1000,0,this.width-1);
      const minZ=Math.max(1,this.collapsedRows);
      const nextZ=clamp(p.z+p.vz*dt/1000,minZ,this.depth-2);
      if(nextX===0&&p.vx<0||nextX===this.width-1&&p.vx>0) p.vx=0;
      if(nextZ===minZ&&p.vz<0||nextZ===this.depth-2&&p.vz>0) p.vz=0;
      p.x=nextX; p.z=nextZ;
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
    const p1={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const p2={j:[-1,0],l:[1,0],i:[0,-1],k:[0,1]};
    if(mode==='duel') {
      if(p1[key]) return [0,p1[key]];
      if(p2[key.toLowerCase()]) return [1,p2[key.toLowerCase()]];
      return null;
    }
    const m={...p1,...p2};
    return m[key]?[0,m[key]]:m[key.toLowerCase()]?[0,m[key.toLowerCase()]]:null;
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
      const [idx,delta]=input; heldMovement.set(key,{idx,x:delta[0],z:delta[1]});
      return;
    }
    const low=key.toLowerCase();
    if(mode==='duel') {
      if(key===' '&&!e.repeat) games[0]?.actionMark();
      if(low==='q'&&!e.repeat) games[0]?.actionMarkOrActivate();
      if(key==='Shift'&&!e.repeat) games[0]?.actionPower();
      if(low==='w'&&!e.repeat) games[0]?.actionAllPowers();
      if(low==='u'&&!e.repeat) games[1]?.actionMark();
      if(low==='o'&&!e.repeat) games[1]?.actionActivate();
      if(low==='e'&&!e.repeat) games[1]?.actionPower();
      if(low==='y'&&!e.repeat) games[1]?.actionAllPowers();
    } else {
      if(key===' '&&!e.repeat) games[0]?.actionMark();
      if(low==='q'&&!e.repeat) games[0]?.actionMarkOrActivate();
      if(low==='w'&&!e.repeat) games[0]?.actionAllPowers();
      if((low==='e'||key==='Enter')&&!e.repeat) games[0]?.actionPower();
    }
    refreshHUD();
  });
  window.addEventListener('keyup',e=>{ heldMovement.delete(e.key); });
  function pauseGame() {
    if(!gameStarted||games.every(g=>g.finished)) return;
    paused=!paused;
    if(paused) ui.pause.showModal(); else ui.pause.close();
  }
  $('#restartRun').addEventListener('click',()=>{ui.pause.close();restart();});
  ui.pause.addEventListener('close',()=>{paused=false;});
  document.querySelectorAll('[data-start]').forEach(b=>b.addEventListener('click',()=>{let m=b.dataset.start;if(b.closest('#startOverlay')&&new URLSearchParams(location.search).get('mode')==='duel')m='duel';start(m);}));
  document.querySelectorAll('[data-dir]').forEach(b=>{
    const map={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
    b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture?.(e.pointerId);touchMovement.set(e.pointerId,map[b.dataset.dir]);});
    const release=e=>touchMovement.delete(e.pointerId);
    b.addEventListener('pointerup',release);b.addEventListener('pointercancel',release);b.addEventListener('lostpointercapture',release);
  });
  document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('pointerdown',e=>{
    e.preventDefault();const action=b.dataset.action;
    if(action==='mark') games[0]?.actionMark();
    else if(action==='activate') games[0]?.actionActivate();
    else if(action==='all-powers') games[0]?.actionAllPowers();
    else games[0]?.actionPower();
    refreshHUD();
  }));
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
  window.addEventListener('blur',()=>{heldMovement.clear();touchMovement.clear();if(gameStarted&&!paused) pauseGame();});

  // Tiny in-browser pattern editor: 0 empty / 1 standard / 2 advantage / 3 forbidden.
  let editorData=Array.from({length:5},()=>Array(6).fill(0));
  function drawEditor() {
    ui.editor.innerHTML='';
    for(let z=0;z<5;z++) for(let x=0;x<6;x++) {
      const b=document.createElement('button');b.type='button';b.className='editor-cell';b.dataset.type=editorData[z][x];
      b.setAttribute('aria-label',`row ${z+1} lane ${x+1}: ${['empty','standard','advantage','black box'][editorData[z][x]]}`);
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
    ui.state.textContent=g.finished?(g.failed?'FAILED':'COMPLETE'):paused?'PAUSED':g.marker?'CELL MARKED':'IN MOTION';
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

  let renderer=null;
  try { renderer=new window.WormWebGLRenderer(canvas); }
  catch(err) { console.error(err); ui.message.textContent='WEBGL UNAVAILABLE · OPEN IN A COMPATIBLE BROWSER'; }
  function resize() { renderer?.resize(); }
  new ResizeObserver(resize).observe(canvas); resize();

  function render(now) {
    let demo=null;
    if(!games.length) {
      demo={width:6,depth:15,support:24,maxSupport:24,player:{x:3,z:12},cubes:[],pending:[],powers:[],effects:[],lastStep:now,interval:1000,marker:null,invulnerableUntil:0};
      for(let z=0;z<5;z++) for(let x=0;x<6;x++) if((x*7+z*11)%4!==1) {
        demo.cubes.push({id:z*6+x,x,z:z+1,prevZ:z,type:(x+z)%13===0?'A':(x+z)%17===0?'F':'N'});
      }
    }
    if(renderer) renderer.render(games,mode,now,demo,flash);
    const ended=games.map((g,i)=>g.finished?`${mode==='duel'?`P${i+1} · `:''}${g.failed?'SHIFT TERMINATED':g.runMode==='practice'?'PATTERN COMPLETE':'CLEARANCE COMPLETE'}`:null).filter(Boolean);
    ui.result.textContent=ended.join('  /  ');ui.result.classList.toggle('visible',ended.length>0||!renderer);
    if(flash>0) flash*=.88;
  }
  function inputVectorFor(index) {
    let x=0,z=0;
    for(const value of heldMovement.values()) if(value.idx===index) { x+=value.x; z+=value.z; }
    if(index===0) for(const value of touchMovement.values()) { x+=value[0]; z+=value[1]; }
    const length=Math.hypot(x,z);
    return length>1?{x:x/length,z:z/length}:{x,z};
  }
  function frame(now) {
    const dt=clamp(now-lastFrameAt,0,50); lastFrameAt=now;
    if(gameStarted&&!paused) {
      for(let i=0;i<games.length;i++) { const g=games[i],input=inputVectorFor(i);g.setMoveInput(input.x,input.z);g.updatePlayer(now,dt);g.currentStep(now); }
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
