/* Procedural low-poly WebGL renderer for Worm League. No external engine or assets. */
(() => {
  'use strict';
  const VERT = `
    attribute vec3 aPosition;
    attribute vec3 aColor;
    uniform mat4 uProjection;
    uniform mat4 uView;
    varying vec3 vColor;
    varying float vDepth;
    void main() {
      vec4 eye = uView * vec4(aPosition, 1.0);
      gl_Position = uProjection * eye;
      vColor = aColor;
      vDepth = -eye.z;
    }
  `;
  const FRAG = `
    precision mediump float;
    varying vec3 vColor;
    varying float vDepth;
    uniform float uFlash;
    void main() {
      float fog = smoothstep(11.0, 34.0, vDepth) * 0.82;
      vec3 haze = vec3(0.34, 0.35, 0.33);
      vec3 color = mix(vColor, haze, fog);
      color = mix(color, vec3(0.55, 0.24, 0.20), uFlash * 0.13);
      gl_FragColor = vec4(color, 1.0);
    }
  `;
  const BG_VERT = `
    attribute vec2 aPosition;
    varying vec2 vUv;
    void main() { vUv = aPosition * 0.5 + 0.5; gl_Position = vec4(aPosition, 0.0, 1.0); }
  `;
  const BG_FRAG = `
    precision mediump float;
    varying vec2 vUv;
    uniform float uFlash;
    void main() {
      float y = vUv.y;
      vec3 top = vec3(0.025, 0.031, 0.039);
      vec3 mid = vec3(0.25, 0.26, 0.24);
      vec3 low = vec3(0.035, 0.039, 0.040);
      float horizon = exp(-pow((y - 0.47) * 5.2, 2.0));
      vec3 c = mix(low, top, smoothstep(0.0, 0.9, y));
      c = mix(c, mid, horizon * 0.66);
      float vignette = 1.0 - smoothstep(0.06, 0.72, distance(vUv, vec2(0.5, 0.53)));
      c *= 0.70 + vignette * 0.30;
      c = mix(c, vec3(0.25, 0.09, 0.075), uFlash * 0.12);
      gl_FragColor = vec4(c, 1.0);
    }
  `;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rgb = (hex, mul=1) => {
    const s = hex.replace('#', '');
    return [parseInt(s.slice(0,2),16)/255*mul, parseInt(s.slice(2,4),16)/255*mul, parseInt(s.slice(4,6),16)/255*mul];
  };
  const mix = (c, m) => c.map(v => clamp(v*m, 0, 1));

  function compile(gl, type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'WebGL shader compile failed');
    return sh;
  }
  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'WebGL program link failed');
    return p;
  }
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([
      f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0
    ]);
  }
  function normalize(v) { const l=Math.hypot(v[0],v[1],v[2])||1; return [v[0]/l,v[1]/l,v[2]/l]; }
  function cross(a,b) { return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
  function dot(a,b) { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  function lookAt(eye, center, up=[0,1,0]) {
    const z=normalize([eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]]);
    const x=normalize(cross(up,z)), y=cross(z,x);
    return new Float32Array([
      x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
      -dot(x,eye),-dot(y,eye),-dot(z,eye),1
    ]);
  }

  class Geometry {
    constructor(transform=null) { this.data=[]; this.transform=transform; }
    vertex(p,c) { if(this.transform) p=this.transform(p); this.data.push(p[0],p[1],p[2],c[0],c[1],c[2]); }
    quad(a,b,c,d,color) {
      this.vertex(a,color);this.vertex(b,color);this.vertex(c,color);
      this.vertex(a,color);this.vertex(c,color);this.vertex(d,color);
    }
    box(x,y,z,sx,sy,sz,colors) {
      const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;
      // Face colors are deliberately flat-shaded, like chunky late-90s low-poly art.
      this.quad([x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],colors.top);
      this.quad([x0,y0,z1],[x0,y1,z1],[x1,y1,z1],[x1,y0,z1],colors.front);
      this.quad([x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1],colors.right);
      this.quad([x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],colors.back);
      this.quad([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],colors.left);
      this.quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],colors.bottom);
    }
    flatBox(x,y,z,sx,sy,sz,color,sideMul=.74) {
      this.box(x,y,z,sx,sy,sz,{top:color,front:mix(color,.78),right:mix(color,sideMul),back:mix(color,.62),left:mix(color,.7),bottom:mix(color,.45)});
    }
    faceQuad(points,color) { this.quad(points[0],points[1],points[2],points[3],color); }
    diamondOnFront(x,y,z,w,h,color) {
      this.faceQuad([[x,y+h,z],[x+w,y,z],[x,y-h,z],[x-w,y,z]], color);
    }
    frontBar(x,y,z,w,h,color,slant=0) {
      // A small bevelled-looking engraved bar on the cube's front (+Z) face.
      const dx=slant*h;
      this.faceQuad([[x-w/2-dx,y-h/2,z],[x+w/2-dx,y-h/2,z],[x+w/2+dx,y+h/2,z],[x-w/2+dx,y+h/2,z]],color);
    }
    ring(x,y,z,radius,thickness,color,fade=1) {
      const c=mix(color,fade), n=32;
      for(let i=0;i<n;i++) {
        const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;
        const ri=radius-thickness/2,ro=radius+thickness/2;
        this.quad([x+Math.cos(a)*ri,y,z+Math.sin(a)*ri],[x+Math.cos(a)*ro,y,z+Math.sin(a)*ro],
          [x+Math.cos(b)*ro,y,z+Math.sin(b)*ro],[x+Math.cos(b)*ri,y,z+Math.sin(b)*ri],c);
      }
    }
    octahedron(x,y,z,r,color) {
      const top=[x,y+r,z],bot=[x,y-r,z],v=[[x+r,y,z],[x,y,z+r],[x-r,y,z],[x,y,z-r]];
      for(let i=0;i<4;i++) {
        const a=v[i],b=v[(i+1)%4];
        this.quad(top,a,b,top,mix(color,1.16));
        this.quad(bot,b,a,bot,mix(color,.70));
      }
    }
    groundDisc(x,y,z,rx,rz,color) {
      const center=[x,y,z], n=18;
      for(let i=0;i<n;i++) {
        const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;
        this.vertex(center,color);
        this.vertex([x+Math.cos(a)*rx,y,z+Math.sin(a)*rz],color);
        this.vertex([x+Math.cos(b)*rx,y,z+Math.sin(b)*rz],color);
      }
    }
    upload(gl,buffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(this.data),gl.DYNAMIC_DRAW);
      return this.data.length/6;
    }
  }

  function laneX(board,x) { return (x-(board.width-1)/2)*1.12; }
  function tileColor(x,z) {
    const base=((x+z)&1)?'#333633':'#3a3c38';
    const lift=clamp((14-z)/14,0,1)*.12;
    return rgb(base,1+lift);
  }
  function addCube(g,board,cube,phase) {
    const x=laneX(board,cube.x), size=.78, h=.82, y=h/2-.045;
    const fromZ=cube.prevZ??cube.z, moving=cube.z!==fromZ;
    const progress=moving?clamp(phase,0,1):0, stepAngle=progress*Math.PI/2;
    const startZ=fromZ+.5,pivotZ=fromZ+1,pivotY=y-.5;
    const centerY=pivotY+.5*(Math.cos(stepAngle)+Math.sin(stepAngle));
    const centerZ=pivotZ+.5*(Math.sin(stepAngle)-Math.cos(stepAngle));
    const totalAngle=((cube.prevRollTurns??cube.rollTurns??0)+progress)*Math.PI/2;
    const ca=Math.cos(totalAngle),sa=Math.sin(totalAngle);
    g.groundDisc(x,-.015,centerZ,.49,.47,rgb('#161818',.85));
    // The hinge is the shared grid edge at z=fromZ+1; each step rolls 90 degrees.
    const mesh=new Geometry(p=>{
      const dy=p[1]-y,dz=p[2]-startZ;
      return [p[0],centerY+dy*ca-dz*sa,centerZ+dy*sa+dz*ca];
    });
    let top,front,right,left;
    if(cube.type==='A') { top=rgb('#c7cfab'); front=rgb('#758064'); right=rgb('#505944'); left=rgb('#606b52'); }
    else if(cube.type==='F') { top=rgb('#4b4945'); front=rgb('#292725'); right=rgb('#18191a'); left=rgb('#202021'); }
    else { top=rgb('#d9d7cd'); front=rgb('#777873'); right=rgb('#4c4e4d'); left=rgb('#5e605d'); }
    const cubeColors={top,front,right,left,back:mix(front,.65),bottom:mix(front,.5)};
    mesh.box(x,y,startZ,size,h,size,cubeColors);
    // Sharp chamfer-like highlight along the upper front edge.
    const zf=startZ+size/2+.003, yf=y+h/2-.045;
    mesh.frontBar(x,yf,zf,size*.86,.018,cube.type==='A'?rgb('#e1e6c9'):cube.type==='F'?rgb('#b77b6e'):rgb('#f4f0e3'));
    if(cube.type==='N') {
      mesh.diamondOnFront(x,y+.01,zf+.002,.105,.11,rgb('#51524c'));
      mesh.diamondOnFront(x,y+.01,zf+.004,.064,.067,rgb('#b9b9ad'));
    } else if(cube.type==='A') {
      mesh.diamondOnFront(x,y+.01,zf+.002,.13,.14,rgb('#374633'));
      mesh.diamondOnFront(x,y+.01,zf+.004,.064,.07,rgb('#dce9bd'));
      mesh.octahedron(x,y+h/2+.085,startZ,.105,rgb('#91d77e'));
    } else {
      const red=rgb('#d08373');
      mesh.frontBar(x,y+.01,zf+.003,.22,.035,red,.45);
      mesh.frontBar(x,y+.01,zf+.004,.22,.035,red,-.45);
      mesh.diamondOnFront(x,y+h*.26,zf+.005,.075,.075,rgb('#b67567'));
    }
    g.data.push(...mesh.data);
  }
  function addCharacter(g,board,player,playerNo,now,invulnerable) {
    const x=laneX(board,player.x),z=player.z+.5,bob=Math.sin(now/125+playerNo)*.035;
    const fall=player.falling,fallT=fall?clamp((now-fall.born)/fall.life,0,1):0;
    const body=new Geometry(p=>[p[0],p[1]-5*fallT*fallT,p[2]]);
    const tint=playerNo===1?rgb('#b7a078'):rgb('#8baeb0');
    const coat={top:rgb('#41403a'),front:rgb('#292b2a'),right:rgb('#1d2020'),left:rgb('#343532'),back:rgb('#242625'),bottom:rgb('#171918')};
    const skin={top:rgb('#c4b9a5'),front:rgb('#aaa18f'),right:rgb('#78746b'),left:rgb('#989182'),back:rgb('#777267'),bottom:rgb('#605d55')};
    const boot={top:rgb('#373832'),front:rgb('#17191a'),right:rgb('#111314'),left:rgb('#292a27'),back:rgb('#151718'),bottom:rgb('#0a0b0c')};
    const dim=invulnerable&&Math.floor(now/95)%2===0?.55:1;
    body.groundDisc(x,-.005,z,.37,.3,rgb('#121516',.84));
    // Square-headed little clearance operator, made from actual 3D pieces.
    body.box(x-.12,.15+bob,z,.16,.28,.19,{top:mix(boot.top,dim),front:mix(boot.front,dim),right:mix(boot.right,dim),left:mix(boot.left,dim),back:mix(boot.back,dim),bottom:boot.bottom});
    body.box(x+.12,.15+bob,z,.16,.28,.19,{top:boot.top,front:boot.front,right:boot.right,left:boot.left,back:boot.back,bottom:boot.bottom});
    body.box(x,.48+bob,z,.40,.48,.28,{top:mix(coat.top,dim),front:mix(coat.front,dim),right:mix(coat.right,dim),left:mix(coat.left,dim),back:mix(coat.back,dim),bottom:coat.bottom});
    body.box(x-.255,.48+bob,z,.13,.36,.19,{top:coat.top,front:coat.front,right:coat.right,left:coat.left,back:coat.back,bottom:coat.bottom});
    body.box(x+.255,.48+bob,z,.13,.36,.19,{top:coat.top,front:coat.front,right:coat.right,left:coat.left,back:coat.back,bottom:coat.bottom});
    body.box(x,.91+bob,z-.01,.245,.28,.24,{top:rgb('#777467'),front:skin.front,right:skin.right,left:skin.left,back:skin.back,bottom:rgb('#655f54')});
    // Distinctive shoulder tab/backpack is visible from the trailing camera.
    body.box(x,.56+bob,z+.16,.23,.29,.09,{top:tint,front:mix(tint,.75),right:mix(tint,.56),left:mix(tint,.72),back:mix(tint,.64),bottom:mix(tint,.4)});
    body.flatBox(x-.09,.92+bob,z+.11,.035,.035,.018,rgb('#e4d6ab'));
    g.data.push(...body.data);
  }
  function buildBoard(board,playerNo,now) {
    board.effects=board.effects.filter(e=>now-e.born<e.life);
    const solid=new Geometry(),effects=new Geometry();
    const half=board.width*1.12/2+.30, depth=board.depth;
    for(let z=0;z<board.depth;z++) for(let x=0;x<board.width;x++) {
      if(z<(board.collapsedRows||0)) continue;
      const px=laneX(board,x), pz=z+.5, col=tileColor(x,z);
      const sides={top:col,front:mix(col,.77),right:mix(col,.63),left:mix(col,.7),back:mix(col,.58),bottom:mix(col,.45)};
      solid.box(px,-.075,pz,1.08,.105,.96,sides);
      // Restrained etched seams make the grid read in perspective without a flat projected fake.
      const seam=rgb('#77796f',.36);
      solid.flatBox(px,-.018,pz-.476,1.00,.009,.012,seam);
      if(board.marker&&board.marker.x===x&&board.marker.z===z) {
        const occupied=board.cubes.some(c=>!c.removed&&c.x===x&&Math.floor(c.z)===z);
        const mark=occupied?rgb('#e5cb85'):rgb('#c7d0c2');
        solid.flatBox(px,-.012,pz,1.00,.018,.88,rgb(occupied?'#746c4c':'#565b56',.95));
        // Four raised corner brackets = clear 3D mark glyph.
        for(const s of [-1,1]) {
          solid.flatBox(px+s*.44,-.002,pz-.38,.018,.025,.11,mark);
          solid.flatBox(px+s*.44,-.002,pz+.38,.018,.025,.11,mark);
        }
      }
      if(board.powers.some(q=>q.x===x&&q.z===z)) {
        solid.flatBox(px,-.003,pz,1.00,.025,.88,rgb('#687552'));
        effects.ring(px,.018,pz,.32,.035,rgb('#d4e3aa'),.84+.12*Math.sin(now/130));
      }
    }
    // A destroyed black box drops one complete deck row, starting at the distant entrance.
    board.floorFalls=(board.floorFalls||[]).filter(f=>now-f.born<f.life);
    for(const fall of board.floorFalls) {
      const t=clamp((now-fall.born)/fall.life,0,1), drop=5*t*t;
      for(let x=0;x<board.width;x++) {
        const px=laneX(board,x),col=tileColor(x,fall.z);
        solid.box(px,-.075-drop,fall.z+.5,1.08,.105,.96,{top:col,front:mix(col,.77),right:mix(col,.63),left:mix(col,.7),back:mix(col,.58),bottom:mix(col,.45)});
      }
    }
    // Low curb and the distant gate frame, all modeled as geometry.
    const rail=rgb('#73766e'), railLight=rgb('#a5a594');
    for(const side of [-1,1]) {
      const rx=side*(half-.015);
      solid.box(rx,.015,depth/2,.10,.22,depth+.08,{top:railLight,front:rail,right:rail,left:mix(rail,.75),back:mix(rail,.62),bottom:mix(rail,.45)});
      for(let z=1;z<depth;z+=3) solid.box(rx,.16,z,.12,.13,.08,{top:railLight,front:rail,right:mix(rail,.75),left:rail,back:rail,bottom:rail});
      solid.box(side*(half+.22),.74,-.02,.16,1.48,.18,{top:railLight,front:rgb('#343735'),right:rgb('#1b1d1d'),left:rgb('#50524d'),back:rgb('#262827'),bottom:rgb('#151718')});
    }
    solid.box(0,1.40,-.02,half*2+.55,.16,.2,{top:railLight,front:rgb('#343735'),right:rgb('#202222'),left:rgb('#53554f'),back:rgb('#262827'),bottom:rgb('#181a1a')});
    solid.flatBox(0,1.39,.09,half*1.55,.035,.02,rgb('#94ad8a'));

    // Moving cubes are independently positioned in world space; the depth buffer handles overlap.
    const phase=clamp((now-board.lastStep)/board.interval,0,1);
    for(const cube of board.cubes) addCube(solid,board,cube,phase);
    for(const e of board.effects) {
      const t=clamp((now-e.born)/e.life,0,1),x=laneX(board,e.x),z=e.z+.5;
      effects.ring(x,-.006,z,.36+t*.78,.035,rgb('#e5dfc8'),1-t*.73);
      effects.ring(x,-.004,z,.19+t*.45,.018,rgb('#9fc2a2'),1-t*.78);
    }
    addCharacter(solid,board,board.player,playerNo,now,now<board.invulnerableUntil);
    return {solid,effects};
  }

  class WormWebGLRenderer {
    constructor(canvas) {
      this.canvas=canvas;
      this.gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
      if(!this.gl) throw new Error('WebGL is unavailable in this browser.');
      const gl=this.gl;
      this.main=program(gl,VERT,FRAG);this.bg=program(gl,BG_VERT,BG_FRAG);
      this.buffer=gl.createBuffer();this.bgBuffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,this.bgBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,1,1,-1,-1,1,1,-1,1]),gl.STATIC_DRAW);
      this.mainLoc={pos:gl.getAttribLocation(this.main,'aPosition'),color:gl.getAttribLocation(this.main,'aColor'),proj:gl.getUniformLocation(this.main,'uProjection'),view:gl.getUniformLocation(this.main,'uView'),flash:gl.getUniformLocation(this.main,'uFlash')};
      this.bgLoc={pos:gl.getAttribLocation(this.bg,'aPosition'),flash:gl.getUniformLocation(this.bg,'uFlash')};
      this.pixelRatio=1;this.width=1;this.height=1;
      this.cameraStates=new WeakMap();
      gl.disable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(.03,.035,.04,1);
    }
    cameraFor(board,now) {
      const desiredX=laneX(board,board.player.x),desiredZ=board.player.z-3;
      let camera=this.cameraStates.get(board);
      if(!camera) {
        camera={x:desiredX,z:desiredZ,last:now};
        this.cameraStates.set(board,camera);
      } else {
        const dt=clamp(now-camera.last,0,100),blend=1-Math.exp(-dt/105);
        camera.x+=(desiredX-camera.x)*blend;camera.z+=(desiredZ-camera.z)*blend;camera.last=now;
      }
      // Keep the 45-degree downward tilt, and orbit the trailing view 22 degrees around Y.
      const target=[camera.x,.7,camera.z],yaw=22*Math.PI/180,trail=14;
      const eye=[camera.x+Math.sin(yaw)*trail,14.7,camera.z+Math.cos(yaw)*trail];
      return {eye,target};
    }
    resize() {
      const r=this.canvas.getBoundingClientRect();
      this.pixelRatio=Math.min(window.devicePixelRatio||1,1.15);
      this.width=Math.max(320,Math.round(r.width*this.pixelRatio));
      this.height=Math.max(220,Math.round(r.height*this.pixelRatio));
      if(this.canvas.width!==this.width||this.canvas.height!==this.height) { this.canvas.width=this.width;this.canvas.height=this.height; }
    }
    viewport(vp) {
      const x=Math.round(vp.x/1280*this.width);
      const w=Math.max(1,Math.round(vp.w/1280*this.width));
      const h=Math.max(1,Math.round(vp.h/700*this.height));
      return {x,y:0,w,h,aspect:w/h};
    }
    drawGeometry(geometry,view,projection,flash) {
      const gl=this.gl, l=this.mainLoc, count=geometry.upload(gl,this.buffer);
      if(!count) return;
      gl.useProgram(this.main);
      gl.enableVertexAttribArray(l.pos);gl.enableVertexAttribArray(l.color);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
      gl.vertexAttribPointer(l.pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(l.color,3,gl.FLOAT,false,24,12);
      gl.uniformMatrix4fv(l.view,false,view);gl.uniformMatrix4fv(l.proj,false,projection);gl.uniform1f(l.flash,flash);
      gl.drawArrays(gl.TRIANGLES,0,count);
    }
    drawBoard(board,playerNo,now,vp,flash) {
      const gl=this.gl, viewPort=this.viewport(vp);
      gl.viewport(viewPort.x,viewPort.y,viewPort.w,viewPort.h);
      gl.scissor(viewPort.x,viewPort.y,viewPort.w,viewPort.h);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const {eye,target}=this.cameraFor(board,now);
      const view=lookAt(eye,target), projection=perspective(47*Math.PI/180,viewPort.aspect,.1,90);
      const scene=buildBoard(board,playerNo,now);
      this.drawGeometry(scene.solid,view,projection,flash);
      this.drawGeometry(scene.effects,view,projection,flash);
    }
    render(games,mode,now,demo,flash=0) {
      const gl=this.gl;
      gl.disable(gl.SCISSOR_TEST);gl.disable(gl.DEPTH_TEST);
      gl.viewport(0,0,this.width,this.height);
      gl.useProgram(this.bg);gl.bindBuffer(gl.ARRAY_BUFFER,this.bgBuffer);
      gl.enableVertexAttribArray(this.bgLoc.pos);gl.vertexAttribPointer(this.bgLoc.pos,2,gl.FLOAT,false,0,0);
      gl.uniform1f(this.bgLoc.flash,flash);
      gl.drawArrays(gl.TRIANGLES,0,6);
      gl.enable(gl.DEPTH_TEST);gl.enable(gl.SCISSOR_TEST);
      if(games.length) {
        if(mode==='duel') {
          const gutter=7,half=(1280-gutter)/2;
          this.drawBoard(games[0],1,now,{x:0,y:0,w:half,h:700},flash);
          this.drawBoard(games[1],2,now,{x:half+gutter,y:0,w:half,h:700},flash);
        } else this.drawBoard(games[0],1,now,{x:0,y:0,w:1280,h:700},flash);
      } else this.drawBoard(demo,1,now,{x:0,y:0,w:1280,h:700},0);
      gl.disable(gl.SCISSOR_TEST);
    }
  }
  window.WormWebGLRenderer=WormWebGLRenderer;
})();
