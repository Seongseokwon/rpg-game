'use strict';
(async () => {
  const status = document.getElementById('status');
  try {
    const res = await fetch('./bounds.json'); if (!res.ok) throw new Error('bounds');
    const bounds = await res.json(), names = Object.keys(bounds), parts = {};
    await Promise.all(names.map(name => new Promise((resolve,reject) => {
      const img = new Image(); img.onload = () => { parts[name] = img; resolve(); }; img.onerror = reject; img.src = `./parts/${name}.webp`;
    })));
    const canvas = document.getElementById('view'), ctx = canvas.getContext('2d');
    const motion = document.getElementById('motion'), pause = document.getElementById('pause');
    let paused = false, elapsed = 0, last = null;
    pause.onclick = () => { paused = !paused; pause.textContent = paused ? '재생' : '일시 정지'; };
    motion.onchange = () => { elapsed = 0; };
    function part(name,x,y,w,h) {
      const [sx,sy,sw,sh] = bounds[name];
      ctx.drawImage(parts[name],sx,sy,sw,sh,x,y,w,h);
    }
    function pivot(x,y,angle,draw) { ctx.save(); ctx.translate(x,y); ctx.rotate(angle); draw(); ctx.restore(); }
    function ease(t) { const u = Math.max(0, Math.min(1, t)); return u*u*(3-2*u); }
    function attackPose(u) {
      if (u < 0.18) return 0.12 * ease(u / 0.18);
      if (u < 0.36) return 0.12 - 0.9 * ease((u - 0.18) / 0.18);
      if (u < 0.5) return -0.78;
      if (u < 0.82) return -0.78 * (1 - ease((u - 0.5) / 0.32));
      return 0;
    }
    function render(now) {
      if (last !== null && !paused) elapsed += Math.min(now-last,100)/1000;
      last = now;
      const t=elapsed, walk=motion.value==='walk', attacking=motion.value==='attack';
      const step=walk ? Math.sin(t*7) : 0, breathe=Math.sin(t*2.5)*0.8;
      const cycle = attacking ? (t%1.35)/1.35 : 0;
      const swing = attacking ? attackPose(cycle) : 0;
      const lean = walk ? step*0.018 : attacking ? swing*0.035 : 0;
      const bob = breathe - (walk ? Math.abs(step)*1.2 : 0);
      function upper(draw) {
        ctx.save(); ctx.translate(240 + step*0.6, 340 + bob); ctx.rotate(lean); ctx.translate(-240,-340);
        draw(); ctx.restore();
      }
      ctx.clearRect(0,0,480,480);
      ctx.fillStyle='rgba(4,12,7,.28)'; ctx.beginPath(); ctx.ellipse(241,432,105,16,0,0,Math.PI*2); ctx.fill();
      upper(()=>pivot(245,219,-0.035*step,()=>part('cape',-145,-2,150,176)));
      pivot(205,337,step*0.13,()=>part('leg-left',-35,-10,76,115));
      pivot(273,337,-step*0.13,()=>part('leg-right',-31,-10,76,115));
      upper(()=>{
        pivot(201,247,-step*0.07,()=>part('arm-left',-47,-9,62,119));
        part('torso',168,207,148,173);
        pivot(301,242,step*0.07+swing,()=>{
          pivot(28,79,-0.7,()=>part('sword',-14,-18,34,114));
          part('arm-right',-4,-8,61,116);
        });
        pivot(243,220,Math.sin(t*2)*0.008,()=>part('head',-113,-159,226,192));
      });
      requestAnimationFrame(render);
    }
    status.textContent='동작을 선택해 관절과 연결 부분을 확인해 주세요.';
    requestAnimationFrame(render);
  } catch (_) { status.textContent='파츠를 불러오지 못했습니다. 새로고침해 주세요.'; }
})();
