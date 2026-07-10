(function(){
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // ---------- sound effects (สร้างเสียงเองไม่ใช้ไฟล์) ----------
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  function beep(freq, duration, type = 'sine', volume = 0.15){
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = volume;
    osc.connect(gain).connect(audioCtx.destination);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }
  function sfxJump(){ beep(520, 0.15, 'square', 0.12); }
  function sfxCollect(){ beep(880, 0.12, 'sine', 0.15); setTimeout(()=>beep(1200,0.1,'sine',0.1), 60); }
  function sfxLose(){ beep(160, 0.4, 'sawtooth', 0.15); }
  function unlockAudio(){ if(audioCtx.state === 'suspended') audioCtx.resume(); }

  // logical resolution
  const LW = 800, LH = 460;
  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr * (rect.width / LW), 0, 0, dpr * (rect.height / LH), 0, 0);
  }
  window.addEventListener('resize', resize);

  const scoreLabel = document.getElementById('scoreLabel');
  const bestLabel = document.getElementById('bestLabel');
  const startScreen = document.getElementById('startScreen');
  const overScreen = document.getElementById('overScreen');
  const overStats = document.getElementById('overStats');
  const startBtn = document.getElementById('startBtn');
  const retryBtn = document.getElementById('retryBtn');
  const zoneUp = document.getElementById('zoneUp');
  const zoneDown = document.getElementById('zoneDown');

  const GROUND_Y = 360;

  let state = 'idle'; // idle | playing | over
  let best = 0;
  let score = 0;
  let speed = 6;
  let baseSpeed = 6;
  let elapsed = 0;
  let spawnTimer = 0;
  let jellyTimer = 0;
  let obstacles = [];
  let jellies = [];
  let particles = [];
  let groundOffset = 0;
  let bgOffset = 0;
  let shake = 0;

  const player = {
    x: 130, y: GROUND_Y, w: 54, h: 54,
    vy: 0, gravity: 1900, jumpForce: -720,
    onGround: true, ducking: false, legPhase: 0,
    squash: 1
  };

  function resetGame(){
    score = 0; speed = baseSpeed; elapsed = 0;
    spawnTimer = 0; jellyTimer = 0.6;
    obstacles = []; jellies = []; particles = [];
    player.y = GROUND_Y; player.vy = 0; player.onGround = true; player.ducking = false;
  }

  function jump(){
    if(state !== 'playing') return;
    if(player.onGround && !player.ducking){
      player.vy = player.jumpForce;
      player.onGround = false;
      sfxJump();
    }
  }
  function duckStart(){
    if(state !== 'playing') return;
    if(player.onGround) player.ducking = true;
  }
  function duckEnd(){ player.ducking = false; }

  window.addEventListener('keydown', (e)=>{
    if(['ArrowUp','Space','KeyW'].includes(e.code)){ e.preventDefault(); jump(); }
    if(['ArrowDown','KeyS'].includes(e.code)){ e.preventDefault(); duckStart(); }
    if(e.code === 'Enter' && state !== 'playing') startGame();
  });
  window.addEventListener('keyup', (e)=>{
    if(['ArrowDown','KeyS'].includes(e.code)) duckEnd();
  });
  zoneUp.addEventListener('pointerdown', (e)=>{ e.preventDefault(); jump(); });
  zoneDown.addEventListener('pointerdown', (e)=>{ e.preventDefault(); duckStart(); });
  zoneDown.addEventListener('pointerup', duckEnd);
  zoneDown.addEventListener('pointerleave', duckEnd);

  startBtn.addEventListener('click', startGame);
  retryBtn.addEventListener('click', startGame);

  function startGame(){
    unlockAudio();
    const bg = document.getElementById('bgMusic');
    if(bg && bg.src){ bg.currentTime = 0; bg.play().catch(()=>{}); }
    resetGame();
    state = 'playing';
    startScreen.classList.add('hidden');
    overScreen.classList.add('hidden');
  }

  function gameOver(){
    state = 'over';
    sfxLose();
    const bg = document.getElementById('bgMusic');
    if(bg && bg.src){ bg.pause(); }
    best = Math.max(best, Math.floor(score));
    bestLabel.textContent = best;
    overStats.textContent = "คะแนน: " + Math.floor(score) + "  •  สถิติสูงสุด: " + best;
    overScreen.classList.remove('hidden');
    shake = 14;
  }

  // ---------- spawning ----------
  function spawnObstacle(){
    const type = Math.random() < 0.7 ? 'low' : 'high';
    if(type === 'low'){
      const kinds = [
        {w:34,h:46,color:'#7A4B24'},
        {w:44,h:34,color:'#5C3A20'},
      ];
      const k = kinds[Math.floor(Math.random()*kinds.length)];
      obstacles.push({x: LW + 20, y: GROUND_Y - k.h, w:k.w, h:k.h, type:'low', color:k.color});
    } else {
      obstacles.push({x: LW + 20, y: GROUND_Y - 96, w:56, h:26, type:'high', color:'#E7893C'});
    }
  }

  function spawnJelly(){
    const highRow = Math.random() < 0.5;
    const y = highRow ? GROUND_Y - 150 : GROUND_Y - 60;
    const colors = ['#FF6B5E','#FFC24B','#6FD6BD','#FF8FAB'];
    const count = 1 + Math.floor(Math.random()*4);
    for(let i=0;i<count;i++){
      jellies.push({x: LW + 30 + i*34, y: y + Math.sin(i)*10, r:12, color: colors[Math.floor(Math.random()*colors.length)], bob: Math.random()*Math.PI*2});
    }
  }

  function spawnParticle(x,y,color){
    particles.push({x,y,vx:(Math.random()-0.5)*160,vy:-Math.random()*200-40,life:0.5,color});
  }

  // ---------- update ----------
  function rectsOverlap(a,b){
    return a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y;
  }

  function update(dt){
    elapsed += dt;
    speed = baseSpeed + Math.min(elapsed * 0.18, 9);
    score += dt * speed * 1.6;

    groundOffset = (groundOffset + speed*dt*40) % 60;
    bgOffset = (bgOffset + speed*dt*8) % LW;

    // player physics
    const targetH = player.ducking ? 32 : 54;
    player.h += (targetH - player.h) * Math.min(1, dt*14);

    if(!player.onGround){
      player.vy += player.gravity * dt;
      player.y += player.vy * dt;
      if(player.y >= GROUND_Y){
        player.y = GROUND_Y;
        player.vy = 0;
        player.onGround = true;
        player.squash = 1.25;
      }
    } else {
      player.y = GROUND_Y;
      player.legPhase += dt * speed * 1.6;
    }
    player.squash += (1 - player.squash) * Math.min(1, dt*10);

    // spawn timers
    spawnTimer -= dt;
    if(spawnTimer <= 0){
      spawnObstacle();
      spawnTimer = Math.max(0.65, 1.5 - elapsed*0.01) + Math.random()*0.5;
    }
    jellyTimer -= dt;
    if(jellyTimer <= 0){
      spawnJelly();
      jellyTimer = 1.6 + Math.random()*1.2;
    }

    // move obstacles
    const pxSpeed = speed * 42 * dt;
    for(const o of obstacles) o.x -= pxSpeed;
    obstacles = obstacles.filter(o => o.x + o.w > -20);

    for(const j of jellies){ j.x -= pxSpeed; j.bob += dt*4; }
    jellies = jellies.filter(j => j.x > -20);

    for(const p of particles){ p.x += p.vx*dt; p.y += p.vy*dt; p.vy += 500*dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);

    // collisions
    const pBox = { x: player.x - player.w/2 + 8, y: player.y - player.h, w: player.w - 16, h: player.h };
    for(const o of obstacles){
      if(rectsOverlap(pBox, o)){
        gameOver();
        return;
      }
    }
    for(const j of jellies){
      const dx = (player.x) - j.x, dy = (player.y - player.h/2) - j.y;
      if(Math.hypot(dx,dy) < j.r + 22){
        score += 8;
        spawnParticle(j.x, j.y, j.color);
        sfxCollect();
        j.x = -9999;
      }
    }
    jellies = jellies.filter(j => j.x > -999);

    scoreLabel.textContent = Math.floor(score);
    if(shake > 0) shake = Math.max(0, shake - dt*40);
  }

  // ---------- drawing ----------
  function drawBackground(){
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for(let i=0;i<4;i++){
      const x = ((i*260 - bgOffset*0.3) % (LW+260)) - 130;
      ctx.beginPath();
      ctx.ellipse(x, 300, 140, 60, 0, Math.PI, 0);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for(let i=0;i<5;i++){
      const x = ((i*220 - bgOffset*0.6) % (LW+220)) - 110;
      const y = 60 + (i%3)*30;
      cloud(x,y);
    }
    ctx.restore();
  }

  function cloud(x,y){
    ctx.beginPath();
    ctx.ellipse(x,y,26,16,0,0,Math.PI*2);
    ctx.ellipse(x+22,y+6,20,13,0,0,Math.PI*2);
    ctx.ellipse(x-20,y+6,18,12,0,0,Math.PI*2);
    ctx.fill();
  }

  function drawGround(){
    ctx.save();
    ctx.fillStyle = '#E9B77C';
    ctx.fillRect(0, GROUND_Y, LW, LH-GROUND_Y);
    ctx.fillStyle = '#D9A465';
    ctx.fillRect(0, GROUND_Y, LW, 8);
    ctx.fillStyle = 'rgba(139,90,43,0.25)';
    for(let x = -groundOffset; x < LW; x += 60){
      ctx.beginPath();
      ctx.moveTo(x, LH);
      ctx.lineTo(x+30, LH);
      ctx.lineTo(x+18, GROUND_Y+8);
      ctx.lineTo(x-12, GROUND_Y+8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawObstacle(o){
    ctx.save();
    if(o.type === 'low'){
      ctx.fillStyle = o.color;
      roundRect(o.x, o.y, o.w, o.h, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      roundRect(o.x+4, o.y+4, o.w-8, 6, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(74,44,31,0.4)';
      for(let i=0;i<3;i++){
        ctx.beginPath();
        ctx.arc(o.x + 8 + i*10, o.y + o.h - 8, 2.4, 0, Math.PI*2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = o.color;
      roundRect(o.x, o.y, o.w, o.h, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      roundRect(o.x+6, o.y+4, o.w-12, 6, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(74,44,31,0.35)';
      for(let i=0;i<4;i++){
        ctx.beginPath();
        ctx.arc(o.x+10+i*11, o.y+o.h-8, 2, 0, Math.PI*2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function roundRect(x,y,w,h,r){
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,x+w,y+h,r);
    ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);
    ctx.arcTo(x,y,x+w,y,r);
    ctx.closePath();
  }

  function drawJelly(j){
    const bob = Math.sin(j.bob) * 4;
    ctx.save();
    ctx.translate(j.x, j.y + bob);
    ctx.fillStyle = j.color;
    ctx.beginPath();
    ctx.ellipse(0,0, j.r, j.r*1.1, 0, 0, Math.PI*2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-4,-5, 3.5, 2.4, -0.4, 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer(){
    const x = player.x, y = player.y, h = player.h, w = player.w;
    ctx.save();
    ctx.translate(x, y);
    const stretch = player.squash;
    ctx.scale(1/stretch*0.9+0.1, stretch*0.9+0.1);

    if(player.onGround){
      const lp = Math.sin(player.legPhase*2)*10;
      ctx.strokeStyle = '#8B5A2B';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, -6); ctx.lineTo(-10 + lp*0.4, 10);
      ctx.moveTo(10, -6); ctx.lineTo(10 - lp*0.4, 10);
      ctx.stroke();
    }

    ctx.fillStyle = '#D79A5C';
    ctx.beginPath();
    ctx.ellipse(0, -h/2, w/2, h/2, 0, 0, Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = '#B87A3E';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.strokeStyle = '#FF8FAB';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w*0.32, -h*0.75);
    ctx.quadraticCurveTo(0, -h*1.05, w*0.32, -h*0.7);
    ctx.stroke();

    ctx.fillStyle = '#4A2C1F';
    const chips = [[-12,-h*0.55],[10,-h*0.4],[-2,-h*0.25],[14,-h*0.15]];
    for(const c of chips){
      ctx.beginPath();
      ctx.arc(c[0], c[1], 3.4, 0, Math.PI*2);
      ctx.fill();
    }

    ctx.fillStyle = '#3A2214';
    ctx.beginPath();
    ctx.arc(8, -h*0.62, 2.6, 0, Math.PI*2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(20, -h*0.6, 2.6, 0, Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = '#3A2214';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(14, -h*0.5, 6, 0.15*Math.PI, 0.85*Math.PI);
    ctx.stroke();

    ctx.restore();
  }

  function drawParticles(){
    for(const p of particles){
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life/0.5);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
  }

  function render(){
    ctx.clearRect(0,0,LW,LH);
    ctx.save();
    if(shake > 0){
      ctx.translate((Math.random()-0.5)*shake, (Math.random()-0.5)*shake);
    }
    drawBackground();
    drawGround();
    for(const o of obstacles) drawObstacle(o);
    for(const j of jellies) drawJelly(j);
    drawPlayer();
    drawParticles();
    ctx.restore();
  }

  // ---------- main loop ----------
  let lastTime = performance.now();
  function loop(now){
    const dt = Math.min(0.033, (now - lastTime)/1000);
    lastTime = now;
    if(state === 'playing') update(dt);
    render();
    requestAnimationFrame(loop);
  }

  resize();
  render();
  requestAnimationFrame(loop);
})();