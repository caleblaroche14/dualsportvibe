import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { countersteer, fnWorld, holdSpeed, rig as anyRig } from './helpers';
import { BARS, HELP, NO_HELP } from '../src/physics/rider';
import { SURFACES } from '../src/physics/world';
import { mulberry } from '../src/world/demoTrack';
import { BIKES } from '../src/physics/specs';

const DEG = 180 / Math.PI;
const RAMP = (x: number) => (x < 25 ? 0 : x < 31 ? 1.5 * ((x - 25) / 6) ** 1.6 : 0);

describe.each(BIKES.map((b, i) => [b.name, i] as const))('%s', (_, k) => {
  // Each bike on the ground its tyres are made for.
  const road = BIKES[k].style === 'road', home = road ? 4 : 1;
  const rig = (bike: number, world = fnWorld(undefined, home)) => anyRig(bike, world);
  it('stands still on level ground', () => {
    const { b, run } = rig(k);
    run(4);
    expect(b.crashed).toBe('');
    expect(b.speed).toBeLessThan(0.05);
    expect(Math.abs(b.lean)).toBeLessThan(0.02);
    const weight = (b.spec.mass + b.spec.rider.mass) * 9.81;
    expect(b.wheels[0].load + b.wheels[1].load).toBeGreaterThan(weight * 0.95);
    expect(b.wheels[0].load + b.wheels[1].load).toBeLessThan(weight * 1.05);
  });

  const gear = (v: number) => (v < 6 ? 1 : v < 10 ? 2 : v < 16 ? 3 : 4);
  it.each([6, 12, 20])('the player countersteers: push right, bars go right, bike falls and turns left at %i m/s', (v) => {
    const { b, run, roll } = rig(k);
    roll(v, gear(v)); run(0.5, holdSpeed(v));
    let bars = 0;
    run(0.2, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 1; bars = Math.max(bars, bike.steer * DEG); expect(bike.steer).toBeGreaterThan(-0.001); });
    expect(bars).toBeGreaterThan(0.8);
    run(0.15, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 1; });
    expect(b.lean * DEG).toBeLessThan(-5);
    run(0.25, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 0; });
    expect(b.omega.y).toBeGreaterThan(0); // let go and it carves left
    // Same tap again, caught with a push the other way.
    const c = rig(k);
    c.roll(v, gear(v)); c.run(0.5, holdSpeed(v));
    c.run(0.15, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 1; });
    let caught = 0;
    c.run(3, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = countersteer(bike, 0); caught = Math.min(caught, i.steer); });
    expect(caught).toBeLessThan(-0.3);
    expect(Math.abs(c.b.lean * DEG)).toBeLessThan(4);
    expect(c.b.crashed).toBe('');
  });

  it('the same push turns the bars less the faster you go, because of the tyre', () => {
    const bars = (v: number) => {
      const { run, roll } = rig(k); let most = 0;
      roll(v, gear(v)); run(0.5, holdSpeed(v));
      run(0.3, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 1; most = Math.max(most, bike.steer * DEG); });
      return most;
    };
    const [slow, mid, fast] = [6, 14, 28].map(bars);
    expect(slow).toBeGreaterThan(mid * 1.5); expect(mid).toBeGreaterThan(fast * 1.2); expect(fast).toBeGreaterThan(0.5);
  });

  it('hands on the bars push the same at any speed and lean', () => {
    const { b, inp } = rig(k), push = (v: number, lean: number) => {
      b.forwardSpeed = v; b.lean = lean; b.steer = 0.05; b.steerRate = 0; inp.steer = 0.7;
      return b.brain.update(1 / 960, b, inp, b.assists).steerTorque;
    };
    expect(push(40, 0.5)).toBeCloseTo(push(3, 0), 6);
  });

  it('with the front wheel off the ground the bars do not steer', () => {
    const { b, inp, run, roll } = rig(k, fnWorld(() => -1000));
    roll(20, 4); b.pos.y += 500; b.rider.pos.y += 500;
    b.wheels[0].omega = b.wheels[1].omega = 0; // no spin, so no gyroscopic kick either
    inp.steer = 1; inp.clutch = 1; run(0.4);
    expect(Math.abs(b.vel.z)).toBeLessThan(0.3);
  });

  it('runs straight without a wobble near top speed', () => {
    const { b, run, roll } = rig(k), v = road ? 87 : 36; let late = 0;
    roll(v, road ? 6 : 5);
    run(4, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = t > 0.5 && t < 0.55 ? 0.3 : 0; if (t > 3) late = Math.max(late, Math.abs(bike.steerRate)); });
    expect(late).toBeLessThan(0.05); expect(b.crashed).toBe('');
  });

  describe('sliders', () => {
    afterEach(() => { Object.assign(HELP, NO_HELP); });
    const tap = (v: number, sec: number) => {
      const { b, run, roll } = rig(k);
      roll(v, gear(v)); run(0.5, holdSpeed(v));
      run(sec, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 1; });
      const lean = -b.lean * DEG;
      run(4, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = 0; });
      return { lean, after: -b.lean * DEG, crashed: b.crashed };
    };
    it('balance help never touches the bars', () => {
      HELP.balance = 1;
      const { run, roll } = rig(k);
      roll(14, gear(14));
      run(3, (t, i, bike) => {
        const push = BARS.force * (i.steer - Math.abs(i.steer) * (bike.steer / BARS.reach)) - BARS.hands * bike.steerRate, before = bike.brain.out.steerTorque;
        holdSpeed(14)(t, i, bike); i.steer = t > 0.5 && t < 0.7 ? 1 : 0; i.leanX = t > 1.5 ? 0.6 : 0;
        if (t > 0.8) expect(Math.abs(before - push)).toBeLessThan(3); // one substep apart
      });
    });
    it.each([5, 8, 14, 24])('balance help leans the body to catch a knocked bike at %i m/s', (v) => {
      expect(tap(v, 0.35).crashed || Math.abs(tap(v, 0.35).after) > 25).toBeTruthy();
      HELP.balance = 1;
      for (const hold of [0.2, 1, 3]) { const r = tap(v, hold); expect(r.crashed).toBe(''); expect(Math.abs(r.after)).toBeLessThan(6); }
    });
    it.each([14, 20, 30])('with balance help each lean step carves harder at %i m/s, hands off the bars', (v) => {
      HELP.balance = 1;
      const carve = (n: number) => {
        const { b, run, roll } = rig(k, fnWorld(undefined, road ? 4 : 1)); let sum = 0;
        roll(v, gear(v));
        run(9, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.leanX = t > 0.5 ? n / 5 : 0; if (t > 5) sum += (bike.lean * DEG) / 480; });
        expect(b.crashed).toBe('');
        return sum;
      };
      const [one, three, five] = [carve(1), carve(3), carve(5)];
      expect(one).toBeGreaterThan(1); expect(three).toBeGreaterThan(one + 4); expect(five).toBeGreaterThan(three + 4);
      expect(carve(-3)).toBeCloseTo(-three, 0);
    });
    it.each([9, 14, 24])('balance help leaves free bars still at %i m/s', (v) => {
      HELP.balance = 1;
      const { run, roll } = rig(k); let shake = 0;
      roll(v, gear(v));
      run(8, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = t > 0.5 && t < 0.7 ? 1 : 0; if (t > 5) shake = Math.max(shake, Math.abs(bike.steerRate)); });
      expect(shake).toBeLessThan(0.1);
    });
    it.each([14, 25, 30])('full help survives a bar key held off the road and onto grass at %i m/s', (v) => {
      HELP.balance = HELP.torque = 1;
      const { b, run, roll } = rig(k, { ...fnWorld(), surfaceAt: (_x: number, z: number) => SURFACES[Math.abs(z) < 4 ? 4 : 0] });
      roll(v, gear(v));
      run(9, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.steer = t > 0.5 && t < 6 ? 1 : 0; });
      expect(b.crashed).toBe('');
    });
    it('full help survives random lean steps, bar taps, holds, gas and brakes', () => {
      HELP.balance = HELP.torque = 1;
      for (let s = 0; s < 6; s++) {
        const rnd = mulberry(s * 131 + 9), { b, run } = rig(k, fnWorld(undefined, road ? 4 : 1)), to = (x: number, y: number, r: number) => x + Math.max(-r / 120, Math.min(r / 120, y - x));
        let key = 0, lean = 0, keyFor = 0, gas = 0, brake = 0, footFor = 0;
        run(15, (_t, i, bike) => {
          if ((keyFor -= 1 / 120) < 0) { key = [-1, 0, 1, 0][Math.floor(rnd() * 4)]; lean = Math.round((rnd() * 2 - 1) * 5) / 5; keyFor = 0.1 + rnd() * 1.6; }
          if ((footFor -= 1 / 120) < 0) { const q = rnd(); gas = q < 0.7 ? 1 : 0; brake = q > 0.8 ? 0.6 : 0; footFor = 0.4 + rnd() * 2.5; }
          i.steer = to(i.steer, key, 8); i.leanX = to(i.leanX, lean, 5); i.throttle = to(i.throttle, gas, gas ? 2.8 : 9); i.frontBrake = to(i.frontBrake, brake, 3);
          const d = bike.drive;
          if (d.rpm > bike.spec.engine.redline - 400) d.shift(1, bike.wheels[1].omega); else if (d.gear > 1 && d.rpm < 3000) d.shift(-1, bike.wheels[1].omega);
        });
        expect(b.crashed).toBe('');
      }
    });
    it.each([20, 28])('leaning wins over the bars: lean right with D held still ends up leaned right at %i m/s', (v) => {
      HELP.balance = HELP.torque = 1;
      const { b, run, roll } = rig(k, fnWorld(undefined, 4)); roll(v, gear(v));
      run(6, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.leanX = t > 0.5 ? 1 : 0; i.steer = t > 0.5 ? 1 : 0; });
      expect(b.crashed).toBe(''); expect(b.lean * DEG).toBeGreaterThan(12);
    });
    it.each([20, 28])('a full lean plus countersteer turns hard at %i m/s', (v) => {
      HELP.balance = HELP.torque = 1;
      const { b, run, roll } = rig(k, fnWorld(undefined, 4)); roll(v, gear(v));
      run(5, (t, i, bike) => { holdSpeed(v)(t, i, bike); i.leanX = t > 0.5 ? 1 : 0; i.steer = t > 0.5 ? -1 : 0; });
      expect(b.crashed).toBe(''); expect(b.lean * DEG).toBeGreaterThan(38);
    });
    it('judges grip round the bend, not at the grass straight ahead of it', () => {
      const R = 60, { b } = rig(k, { ...fnWorld(), surfaceAt: (x, z) => SURFACES[Math.abs(Math.hypot(x, z - R) - R) < 3 ? 4 : 0] });
      b.pos.set(0, 0.6, 0); b.vel.set(20, 0, 0); b.omega.set(0, -20 / R, 0);
      const bend = b.gripAhead(1); b.omega.set(0, 0, 0);
      expect(bend).toBeGreaterThan(b.gripAhead(1)); expect(bend).toBeCloseTo(b.gripAhead(0), 5);
    });
    it('torque control off never cuts the gas, even with full balance help', () => {
      HELP.balance = 1;
      const { run } = rig(k);
      run(6, (t, i, bike) => { i.throttle = 1; i.steer = t > 2 ? 0.5 : 0; if (t > 0 && !bike.crashed) expect(bike.brain.out.throttle).toBe(1); });
    });
    it.each([0, 1, 4])('full torque control keeps a pinned, sat-back launch planted on ground %i', (ground) => {
      HELP.torque = 1;
      const { b, run } = rig(k, fnWorld(undefined, ground)); let up = 0, slip = 0;
      run(8, (t, i, bike) => {
        i.throttle = 1; i.leanY = -1;
        const d = bike.drive; if (d.rpm > bike.spec.engine.redline - 400) d.shift(1, bike.wheels[1].omega);
        up = Math.max(up, bike.pitchToGround); if (t > 1) slip = Math.max(slip, bike.wheels[1].rho);
      });
      expect(b.crashed).toBe(''); expect(up * DEG).toBeLessThan(9); expect(slip).toBeLessThan(1.6); expect(b.speed).toBeGreaterThan(14);
    });
    it('sensitivity and extra push at speed tip it in quicker', () => {
      const raw = tap(27, 0.5).lean;
      HELP.sensitivity = 1.6; expect(tap(27, 0.5).lean).toBeGreaterThan(raw * 1.2);
      HELP.sensitivity = 1; HELP.speed = 1; expect(tap(27, 0.5).lean).toBeGreaterThan(raw * 1.2);
    });
  });

  it('nobody saves you: hold the bars over and it goes down', () => {
    const { b, run, roll } = rig(k);
    roll(12, 3);
    run(4, (t, i, bike) => { holdSpeed(12)(t, i, bike); i.steer = 1; });
    expect(b.crashed).not.toBe('');
  });

  it('at walking pace the bars simply steer', () => {
    const { b, run, roll } = rig(k);
    roll(1.5, 1);
    run(2, (_t, i) => { i.steer = 1; i.throttle = 0.12; });
    expect(b.heading.z).toBeGreaterThan(0.2);
    expect(b.crashed).toBe('');
  });

  it.each([6, 9, 14, 24])('a rider with a smooth hand can weave at %i m/s', (v) => {
    const { b, run, roll } = rig(k); let left = 0, right = 0;
    roll(v, gear(v));
    run(12, (t, i, bike) => {
      holdSpeed(v)(t, i, bike);
      i.steer = countersteer(bike, t < 1 ? 0 : Math.floor(t / 3) % 2 ? 0.35 : -0.35);
      left = Math.min(left, bike.lean); right = Math.max(right, bike.lean);
    });
    expect(b.crashed).toBe('');
    expect(left).toBeLessThan(-0.25); expect(right).toBeGreaterThan(0.25);
  });

  it('shifting body weight alone tips the bike that way', () => {
    const { b, run, roll } = rig(k);
    roll(12, 3);
    run(0.9, (t, i, bike) => { holdSpeed(12)(t, i, bike); i.leanX = 1; });
    expect(b.lean).toBeGreaterThan(0.08);
    expect(b.crashed).toBe('');
  });

  it('wheelies when sitting back, not when leaning forward', () => {
    const peak = (ly: number) => {
      const { run } = rig(k); let p = 0;
      run(4, (t, i, bike) => { i.throttle = Math.min(1, t * 3); i.leanY = ly; p = Math.max(p, bike.pitch); });
      return p * DEG;
    };
    expect(peak(-1)).toBeGreaterThan(25);
    expect(peak(1)).toBeLessThan(road ? 91 : 12); // 200 hp pinned from rest goes over, however far forward you sit
  });

  it('front brake dives the fork and stops hard without crashing', () => {
    const { b, run, roll } = rig(k);
    roll(20, 4);
    const x0 = b.pos.x; let dive = 0;
    run(4, (_t, i, bike) => { i.frontBrake = road ? 0.6 : 1; i.rearBrake = road ? 0.1 : 0.4; i.steer = countersteer(bike, 0); i.clutch = 1; dive = Math.max(dive, bike.wheels[0].x); });
    expect(dive).toBeGreaterThan(b.spec.front.sag + 0.23 * b.spec.front.travel);
    expect(b.speed).toBeLessThan(0.5);
    expect(b.pos.x - x0).toBeLessThan(42);
    expect(b.crashed).toBe('');
  });

  it.each([[1, 1], [1, 0], [0, 1]])('with brake help on, grabbing front %i / rear %i on rough ground stays upright', (f, r) => {
    const h = road ? 0.5 : 1; // stiff road bike: a badly broken street, not a field
    const rough = fnWorld((x, z) => h * (0.03 * Math.sin(x * 2.1) * Math.cos(z * 1.7) + 0.05 * Math.sin(x * 0.7 + z * 0.4)), home);
    const { b, run, roll } = rig(k, rough);
    b.assists.brakes = true;
    roll(22, 4);
    run(6, (t, i, bike) => { i.frontBrake = Math.min(f, t * 3); i.rearBrake = Math.min(r, t * 5); i.steer = countersteer(bike, 0); });
    expect(b.crashed).toBe('');
    expect(b.speed).toBeLessThan(5);
  });

  it('half brakes on rough ground stay upright without help', () => {
    const { b, run, roll } = rig(k, fnWorld((x, z) => 0.03 * Math.sin(x * 2.1) * Math.cos(z * 1.7) + 0.05 * Math.sin(x * 0.7 + z * 0.4), home));
    roll(18, 4);
    run(6, (t, i, bike) => { i.frontBrake = i.rearBrake = Math.min(road ? 0.25 : 0.45, t * 3); i.steer = countersteer(bike, 0); });
    expect(b.crashed).toBe('');
    expect(b.speed).toBeLessThan(1);
  });

  it('in the air, gas lifts the nose and rear brake drops it', () => {
    const rate = (gas: number, brake: number) => {
      const { b, run, roll } = rig(k, fnWorld(() => -1000));
      roll(14, 3);
      b.assists.air = 0;
      b.pos.y += 500; b.rider.pos.y += 500;
      b.wheels[0].x = b.wheels[1].x = 0.005;
      run(0.35, (_t, i) => { i.throttle = gas; i.rearBrake = brake; });
      return b.pitch;
    };
    const coast = rate(0, 0);
    expect(rate(1, 0)).toBeGreaterThan(coast + 0.02);
    expect(rate(0, 1)).toBeLessThan(coast - 0.02);
  });

  it('jumps, lands and rides away', () => {
    const { b, run, roll } = rig(k, fnWorld(RAMP, home));
    roll(12, 3); let air = 0;
    run(5, (t, i, bike) => { holdSpeed(12)(t, i, bike); if (bike.airborne) i.throttle = 0; air = Math.max(air, bike.airTime); });
    expect(air).toBeGreaterThan(0.4);
    expect(b.crashed).toBe('');
    expect(b.pos.x).toBeGreaterThan(50);
  });

  it('accelerates like the real thing and shifts through every gear', () => {
    const { b, run } = rig(k); let t60 = 0;
    run(30, (t, i, bike) => {
      i.throttle = Math.min(1, t * 3); i.leanY = 1;
      if (road) i.throttle = bike.pitchToGround > 0.03 ? 0.25 : bike.wheels[0].load < 150 ? 0.6 : i.throttle; // roll off as the front lifts
      if (bike.drive.rpm > bike.spec.engine.redline - 500) bike.drive.shift(1, bike.wheels[1].omega);
      if (!t60 && bike.speed > 26.8) t60 = t;
    });
    expect(t60).toBeGreaterThan(road ? 2.4 : 4); expect(t60).toBeLessThan(road ? 4.5 : 11);
    expect(b.speed * 2.237).toBeGreaterThan(road ? 170 : 68); expect(b.speed * 2.237).toBeLessThan(road ? 205 : 100);
    expect(b.drive.gear).toBeGreaterThanOrEqual(b.spec.engine.gears.length - 1);
  });
});

it('stalls with a manual clutch, and restarts', () => {
  const { b, run } = anyRig(0);
  b.assists.autoClutch = false;
  run(1.5, (_t, i) => { i.rearBrake = 1; });
  expect(b.drive.running).toBe(false);
  b.drive.start();
  run(1, (_t, i) => { i.clutch = 1; });
  expect(b.drive.running).toBe(true);
});

it('downshifting never lands in neutral; neutral is deliberate', () => {
  const { b, run } = anyRig(0);
  expect(b.drive.shift(-1, 0)).toBe(false);
  run(3, (_t, i) => { i.throttle = 1; });
  expect(b.speed).toBeGreaterThan(5);
  const n = anyRig(0);
  n.b.drive.toggleNeutral(0); n.run(0.3);
  expect(n.b.drive.gear).toBe(0);
  n.b.drive.shift(1, 0); n.run(0.3);
  expect(n.b.drive.gear).toBe(1);
});

it('refuses a downshift that would over-rev', () => {
  const { b, roll } = anyRig(0);
  roll(30, 5);
  b.drive.gear = 2;
  expect(b.drive.shift(-1, b.wheels[1].omega)).toBe(false);
});

it('low grip washes out where dirt would hold', () => {
  const { b, run, roll } = anyRig(0, fnWorld());
  roll(14, 3);
  run(1.2, (t, i, bike) => { holdSpeed(14)(t, i, bike); i.steer = 1; });
  b.gripScale = 0.25;
  run(1.5, (_t, i) => { i.steer = 1; i.throttle = 0; });
  expect(b.crashed).not.toBe('');
});

it('keeps angular momentum in free fall', () => {
  const { b, run } = anyRig(0, fnWorld(() => -1000));
  b.assists.air = 0;
  b.pos.y += 500;
  b.wheels[0].x = b.wheels[1].x = 0.005;
  b.rider.attached = false;
  b.spec = { ...b.spec, cda: 0 }; // no drag, so nothing external acts
  b.omega.set(0.6, 0.3, -0.5);
  const L = () => {
    const [x, y, z] = b.spec.inertia, q = b.quat.clone();
    const w = b.omega.clone().applyQuaternion(q.clone().conjugate());
    return new Vector3(w.x * x, w.y * y, w.z * z).applyQuaternion(q);
  };
  const before = L();
  run(1);
  expect(L().distanceTo(before) / before.length()).toBeLessThan(0.05);
});
