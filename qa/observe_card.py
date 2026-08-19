#!/usr/bin/env python3
"""
Observation-card runner: physical plausibility P1-P7 (repeatable, the verify end of the AI Loop)
Usage: python3 observe_card.py            → run the full suite, output a JSON report
"""
import json, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).parent
GAME_URL = "file://" + str((ROOT / "yarbo_game.html").resolve())

BATTERY = r"""
window.__obs = (function(){
  const R = { meta:{ver: GAME_VERSION}, metrics:{} };
  const corners = [[1.35,0.95],[1.35,-0.95],[-1.35,0.95],[-1.35,-0.95]];
  const _v = new THREE.Vector3();
  function embedDepth(){
    let m = -9;
    robot.updateMatrixWorld(true);
    for (const [lx,lz] of corners){
      _v.set(lx, 0.14, lz).applyMatrix4(robot.matrixWorld); // real corner point (includes pose)
      m = Math.max(m, groundH(_v.x, _v.z) - _v.y);
    }
    return m;
  }
  function drive(hdg, secs, rec){
    robotState.heading = hdg; robotState.speed = 0;
    keys['w'] = true;
    const n = Math.round(secs*1000/42);
    for (let i=0;i<n;i++){ window.__step(42,42); if(rec) rec(); }
    keys['w'] = false;
  }
  function tp(x,z,h){ robotState.x=x; robotState.z=z; robotState.heading=h||0; robotState.speed=0; window.__step(84,42); }

  return {
    P1_slopeEmbed(){
      let worst = {v:-9};
      const runs = [
        [ 30, 100, 0 ],          // traverse across the slope (along contour)
        [ 40, 90, Math.PI/2*3 ], // straight uphill (facing +z: heading=-π/2*?)
        [ 20, 92, -0.7 ],       // diagonal uphill
      ];
      // uphill toward +z: dz=+ → heading=-π/2
      runs[1][2] = -Math.PI/2;
      for (const [x,z,h] of runs){
        tp(x,z,h);
        drive(h, 3.2, ()=>{ const e=embedDepth(); if(e>worst.v) worst={v:e,x:+robotState.x.toFixed(1),z:+robotState.z.toFixed(1)}; });
      }
      R.metrics.P1_slopeEmbed_m = {value:+worst.v.toFixed(3), worstAt:[worst.x,worst.z], pass: worst.v < 0.15};
    },
    P2_water(){
      const waters = [{name:'pond',cx:30,cz:86,r:8.5},{name:'lake',cx:320,cz:-220,r:68}];
      const res = [];
      for (const w of waters){
        let maxIn = -99;
        for (const ang of [0, Math.PI/2, Math.PI, -Math.PI/2]){
          const sx = w.cx + Math.cos(ang)*(w.r+14), sz = w.cz + Math.sin(ang)*(w.r+14);
          const h = Math.atan2(-(w.cz-sz), w.cx-sx);
          tp(sx,sz,h);
          drive(h, 3.0, ()=>{ const d = Math.hypot(robotState.x-w.cx, robotState.z-w.cz); maxIn = Math.max(maxIn, w.r-d); });
        }
        res.push({name:w.name, intrusion_m:+maxIn.toFixed(2)});
      }
      const worst = Math.max(...res.map(r=>r.intrusion_m));
      R.metrics.P2_waterIntrusion_m = {value:worst, detail:res, pass: worst < 0.5};
    },
    P3_solids(){
      const res = [];
      // walls: ram head-on, check whether it passes through to the other side
      const walls = [
        {name:'estateWall_S', from:[30,4], axis:'z', line:12, dir:1},
        {name:'estateWall_N', from:[30,132], axis:'z', line:124, dir:-1},
        {name:'estateWall_E', from:[132,60], axis:'x', line:124, dir:-1},
        {name:'estateWall_W', from:[-16,60], axis:'x', line:-8, dir:1},
      ];
      for (const w of walls){
        const h = w.axis==='z' ? (w.dir>0 ? -Math.PI/2 : Math.PI/2) : (w.dir>0 ? 0 : Math.PI);
        tp(w.from[0], w.from[1], h);
        let crossed = false;
        drive(h, 3.0, ()=>{
          const v = w.axis==='z' ? robotState.z : robotState.x;
          if ((v - w.line) * w.dir > 2.0) crossed = true;
        });
        res.push({name:w.name, crossed});
      }
      // buildings: no-entry radius (after ramming, distance to center must not be less than fr)
      const solids = [
        {name:'hendersonHouse', x:58, z:44, fr:6.5}, {name:'garage', x:84, z:26, fr:3.5},
        {name:'gusShed', x:-252, z:-36, fr:2.2}, {name:'gusHouse', x:-300, z:-60, fr:5.5},
        {name:'priyaHouse', x:58, z:-56, fr:5.5}, {name:'margaretHouse', x:-120, z:-98, fr:5},
      ];
      for (const t of solids){
        let minD = 99;
        for (const ang of [0.4, Math.PI+0.4]){
          const sx = t.x + Math.cos(ang)*14, sz = t.z + Math.sin(ang)*14;
          const h = Math.atan2(-(t.z-sz), t.x-sx);
          tp(sx,sz,h);
          drive(h, 2.4, ()=>{ minD = Math.min(minD, Math.hypot(robotState.x-t.x, robotState.z-t.z)); });
        }
        res.push({name:t.name, minDist:+minD.toFixed(2), breach: minD < t.fr});
      }
      const breaches = res.filter(r=>r.crossed || r.breach);
      R.metrics.P3_solidBreach = {value:breaches.length, detail:res, pass: breaches.length===0};
    },
    P4_creatures(){
      // place visible creatures
      deerGroup.visible = true; deerGroup.position.set(40,groundH(40,74),74); deerT = 0.1;
      raccoon.visible = true; raccoon.position.set(50,groundH(50,68),68);
      cat1.visible = true; cat1.position.set(44,groundH(44,60)+0.2,60);
      kid.visible = true; kid.position.set(34,groundH(34,62),62);
      const targets = [
        {name:'deer', get:()=>[deerGroup.position.x,deerGroup.position.z]},
        {name:'raccoon', get:()=>[raccoon.position.x,raccoon.position.z]},
        {name:'cat', get:()=>[cat1.position.x,cat1.position.z]},
        {name:'kid', get:()=>[kid.position.x,kid.position.z]},
        {name:'dog', get:()=>[dogState.x,dogState.z]},
        {name:'gusOnMower', get:()=>[NPCS.gus.pos[0],NPCS.gus.pos[2]]},
      ];
      const res = [];
      for (const t of targets){
        const [tx,tz] = t.get();
        const h = 0;
        tp(tx-8, tz, 0);
        let minD = 99;
        drive(0, 2.4, ()=>{ const [cx,cz]=t.get(); minD=Math.min(minD, Math.hypot(robotState.x-cx, robotState.z-cz)); });
        res.push({name:t.name, minDist:+minD.toFixed(2)});
      }
      const overl = res.filter(r=>r.minDist < 0.9);
      R.metrics.P4_creatureOverlap = {value:overl.length, detail:res, pass: overl.length===0};
      deerGroup.visible=false; raccoon.visible=false; cat1.visible=false;
    },
    P5_float(){
      tp(-60,0,0); let g=-9;
      drive(0,3,()=>{ g=Math.max(g, robot.position.y - groundH(robotState.x,robotState.z)); });
      R.metrics.P5_floatGap_m = {value:+g.toFixed(3), pass: g < 0.25};
    },
    P6_pose(){
      tp(30,106,-Math.PI/2); window.__step(1200,42);
      // local gradient (smoothstep is steeper in the middle; pose should match the local slope, not the global average)
      const dz = 1.0;
      const g1 = groundH(robotState.x, robotState.z - dz), g2 = groundH(robotState.x, robotState.z + dz);
      const slopeDeg = Math.atan2(Math.abs(g2 - g1), 2*dz)/Math.PI*180;
      const pitchDeg = Math.abs(robotState.pitch)/Math.PI*180;
      R.metrics.P6_poseErr_deg = {value:+Math.abs(pitchDeg-slopeDeg).toFixed(1), slope:+slopeDeg.toFixed(1), pitch:+pitchDeg.toFixed(1), pass: Math.abs(pitchDeg-slopeDeg) < 8};
    },
    P7_access(){
      // paired metric: guards against a "welded-shut world". All 8 legal paths must be reachable
      const paths = [
        {name:'road_EW', from:[-120,0,0], to:[-60,0], secs:8.5},
        {name:'dock_in', from:[178,-24,0], to:[193,-24]},
        {name:'estate_gate', from:[64.5,4,-Math.PI/2], to:[64.5,30]},
        {name:'margaret_drive', from:[-70,-4,Math.PI/2], to:[-76,-38], secs:6},
        {name:'gus_yard', from:[-264,-24,Math.PI/2], to:[-264,-44]},
        {name:'priya_lawn', from:[40,-6,Math.PI/2], to:[36,-40], secs:6},
        {name:'gusDemo', from:[-296,-92,0], to:[-282,-92]},
        {name:'slope_top', from:[50,88,-Math.PI/2], to:[50,112], secs:6},
      ];
      const res = [];
      for (const p of paths){
        tp(...p.from);
        const h = Math.atan2(-(p.to[1]-p.from[1]), p.to[0]-p.from[0]);
        robotState.heading = h;
        let ok = false;
        drive(h, p.secs || 5.0, ()=>{ if (Math.hypot(robotState.x-p.to[0], robotState.z-p.to[1]) < 4) ok = true; });
        res.push({name:p.name, ok});
      }
      const fails = res.filter(r=>!r.ok);
      R.metrics.P7_accessibility = {value:res.length-fails.length+'/'+res.length, detail:res, pass: fails.length===0};
    },
    P8_camera(){
      // whether the camera→robot line of sight is blocked by terrain (robot invisible behind a slope). tickCamera already handles the camera point clipping into the ground, but not occlusion along the line.
      const spots = [
        [30,106,-Math.PI/2], [22,94,0], [40,100,0.6],   // 35° back-slope area (most prone to occlusion)
        [56,40,0], [-120,-98,0],                          // beside houses
        [-60,0,0], [180,-24,2.4],                         // flat road / dock
      ];
      let worst = {occ:-9, at:[0,0]};
      for (const [x,z,h] of spots){
        robotState.x=x; robotState.z=z; robotState.heading=h||0; robotState.speed=0;
        cam.pitch=0.16; cam.tPitch=0.16; cam.dist=26; cam.tDist=26;   // lower the view angle to create occlusion risk
        window.__step(1400,42);
        const c=camera.position, t=camTarget;
        let occ=-9;
        for (let s=0.06; s<=0.94; s+=0.04){
          const px=c.x+(t.x-c.x)*s, py=c.y+(t.y-c.y)*s, pz=c.z+(t.z-c.z)*s;
          occ = Math.max(occ, groundH(px,pz) - py);   // terrain rising above the line of sight = occlusion depth
        }
        if (occ>worst.occ) worst={occ:+occ.toFixed(2), at:[x,z]};
      }
      R.metrics.P8_cameraOcclusion_m = {value:worst.occ, worstAt:worst.at, pass: worst.occ < 0.5,
        note:'Max depth the camera->robot line of sight is occluded by terrain (<0.5 passes); tickCamera has an occlusion-lift fix (v3.2.1)'};
    },
    P9_cameraBuilding(){
      // whether the camera point lands inside a building footprint and below the roof (clipping into a house). tickCamera only guards against ground clipping/occlusion, not building clipping.
      const bld = [
        {name:'hendersonHouse', x:58, z:44, fr:6.5}, {name:'garage', x:84, z:26, fr:3.5},
        {name:'gusHouse', x:-300, z:-60, fr:5.5}, {name:'priyaHouse', x:58, z:-56, fr:5.5},
        {name:'margaretHouse', x:-120, z:-98, fr:5},
      ];
      let worst = {pen:-9, at:null, dist:0};
      for (const b of bld){
        for (const ang of [0.6, Math.PI+0.6]){                 // approach close on both sides of the house
          robotState.x = b.x + Math.cos(ang)*(b.fr+3); robotState.z = b.z + Math.sin(ang)*(b.fr+3); robotState.speed=0;
          for (const dist of [9, 26]){                          // close-in zoom + default view distance (close-in is where house-clipping risk is)
            for (let yaw=0; yaw<Math.PI*2; yaw+=Math.PI/3){     // sweep the camera all the way around
              cam.yaw=yaw; cam.tYaw=yaw; cam.pitch=0.16; cam.tPitch=0.16; cam.dist=dist; cam.tDist=dist;
              window.__step(300,42);
              const c=camera.position, roof=groundH(b.x,b.z)+6;
              if (c.y < roof){ const pen=b.fr - Math.hypot(c.x-b.x, c.z-b.z); if(pen>worst.pen) worst={pen:+pen.toFixed(2), at:b.name, dist}; }
            }
          }
        }
      }
      R.metrics.P9_cameraInBuilding_m = {value:worst.pen, worstAt:worst.at, pass: worst.pen < 0.5,
        note:'Max depth the camera point sinks into a building footprint below roof height (<0.5 passes); tickCamera has an anti-clip lift for buildings (v3.2.3), incl. close zoom'};
    },
    P10_armClip(){
      // whether the claw tip pokes into the ground while the arm is grabbing (over-reaching downward clips through the ground)
      startFree('arm'); window.__step(400,42);          // attach the A1 arm + re-lay the yard items
      const _v = new THREE.Vector3(); let worst = {clip:-9, item:null, st:''}; let tested=0;
      const items = (typeof yardItems!=='undefined') ? yardItems.filter(it=>!it.done && it.mesh && it.mesh.visible) : [];
      for (const it of items){
        if (tested>=6) break;
        robotState.x = it.x - 2.2; robotState.z = it.z; robotState.heading = 0; robotState.speed = 0;
        window.__step(200,42);
        if (grabSeq.st !== 'idle' && typeof grabReset==='function') grabReset();
        missGrab = true;                                 // ensure no miss, so it runs the full downward reach
        armHandle(it); tested++;
        for (let i=0;i<160 && grabSeq.st!=='idle'; i++){
          window.__step(42,42);
          clawTip.getWorldPosition(_v);
          const clip = groundH(_v.x, _v.z) - _v.y;       // >0 = claw tip below the ground
          if (clip>worst.clip) worst={clip:+clip.toFixed(2), item:it.type, st:grabSeq.st};
        }
      }
      R.metrics.P10_armTipClip_m = {value:worst.clip, worstAt:(worst.item||'none')+'/'+worst.st, tested, pass: worst.clip < 0.1,
        note:'Max depth the arm gripper tip penetrates the ground during a grab (<0.1 passes); baseline -0.94 is clean, kept as a gate against future regressions'};
    },
    report(){ R.pass = Object.values(R.metrics).every(m=>m.pass); return R; }
  };
})();
"""

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 960, "height": 540})
    page.add_init_script("try{localStorage.clear()}catch(e){}; window.requestAnimationFrame = () => 0;")
    page.goto(GAME_URL)
    page.wait_for_function("typeof window.__step === 'function'")
    page.evaluate("document.getElementById('startBtn').click(); window.__step(4600,42);")
    page.evaluate(BATTERY)
    for m in ["P1_slopeEmbed", "P2_water", "P3_solids", "P4_creatures", "P5_float", "P6_pose", "P7_access", "P8_camera", "P9_cameraBuilding", "P10_armClip"]:
        page.evaluate(f"window.__obs.{m}()")
        print(f"  {m} done", flush=True)
    report = page.evaluate("window.__obs.report()")
    browser.close()

out = ROOT / "obs_report.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=1))
print(json.dumps(report, ensure_ascii=False, indent=1))
print("PASS" if report["pass"] else "FAIL", file=sys.stderr)
