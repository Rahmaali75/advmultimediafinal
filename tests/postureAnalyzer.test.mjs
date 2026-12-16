import assert from "node:assert/strict";
import { PostureAnalyzer } from "../js/postureAnalyzer.js";

function makeLandmarks({ lx, ly, rx, ry, noseX = 0.5, noseY = 0.3, vis = 0.99 }) {
  const arr = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
  arr[0] = { x: noseX, y: noseY, z: 0, visibility: 0.99 };
  arr[11] = { x: lx, y: ly, z: 0, visibility: vis };
  arr[12] = { x: rx, y: ry, z: 0, visibility: vis };
  return arr;
}

function makeWorld({ wy = -0.5, wz = 0.0, halfWidth = 0.2 }) {
  const arr = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.99 }));
  arr[11] = { x: halfWidth, y: wy, z: wz, visibility: 0.99 };
  arr[12] = { x: -halfWidth, y: wy, z: wz, visibility: 0.99 };
  return arr;
}

const analyzer = new PostureAnalyzer();
let t = 1000;

// 1. Calibration completes after 35 frames
analyzer.startCalibration(t);
const upright = makeLandmarks({ lx: 0.7, ly: 0.65, rx: 0.3, ry: 0.65 });
const uprightWorld = makeWorld({ wy: -0.5, wz: 0.0 });
let calRes;
for (let i = 0; i < 35; i++) {
  t += 50;
  calRes = analyzer.addCalibrationSample(upright, uprightWorld, t);
}
assert.equal(calRes.done, true);

// 2. Head movement is ignored
const headMoved = makeLandmarks({ lx: 0.7, ly: 0.65, rx: 0.3, ry: 0.65, noseX: 0.85, noseY: 0.55 });
for (let i = 0; i < 10; i++) {
  t += 500;
  assert.equal(analyzer.analyzeFrame(headMoved, uprightWorld, t).status, "good");
}

// 3. Moving closer or farther with straight posture does not trigger alerts
const closerStraight = makeLandmarks({ lx: 0.77, ly: 0.7025, rx: 0.23, ry: 0.7025 });
for (let i = 0; i < 15; i++) {
  t += 400;
  assert.equal(analyzer.analyzeFrame(closerStraight, uprightWorld, t).status, "good");
}

const fartherStraight = makeLandmarks({ lx: 0.63, ly: 0.5975, rx: 0.37, ry: 0.5975 });
for (let i = 0; i < 15; i++) {
  t += 400;
  assert.equal(analyzer.analyzeFrame(fartherStraight, uprightWorld, t).status, "good");
}

// 4. Slouching triggers bad_posture after 3s grace period (even while farther)
const fartherSlouched = makeLandmarks({ lx: 0.63, ly: 0.66, rx: 0.37, ry: 0.66 });
let slouchRes;
for (let i = 0; i < 20; i++) {
  t += 250;
  slouchRes = analyzer.analyzeFrame(fartherSlouched, uprightWorld, t);
}
assert.equal(slouchRes.status, "bad_posture");
assert.ok(slouchRes.reasons.includes("back_slouch"));

// 5. Tilted shoulder triggers bad_posture after 3s
for (let i = 0; i < 15; i++) {
  t += 200;
  analyzer.analyzeFrame(upright, uprightWorld, t);
}
const tilted = makeLandmarks({ lx: 0.7, ly: 0.72, rx: 0.3, ry: 0.62 });
let tiltRes;
for (let i = 0; i < 20; i++) {
  t += 250;
  tiltRes = analyzer.analyzeFrame(tilted, uprightWorld, t);
}
assert.equal(tiltRes.status, "bad_posture");
assert.ok(tiltRes.reasons.includes("shoulder_tilt"));

// 6. Curling/rounding shoulders inward in 3D triggers shoulder_curl
for (let i = 0; i < 15; i++) {
  t += 200;
  analyzer.analyzeFrame(upright, uprightWorld, t);
}
const curledWorld = makeWorld({ wy: -0.5, wz: 0.0, halfWidth: 0.175 });
let curlRes;
for (let i = 0; i < 20; i++) {
  t += 250;
  curlRes = analyzer.analyzeFrame(upright, curledWorld, t);
}
assert.equal(curlRes.status, "bad_posture");
assert.ok(curlRes.reasons.includes("shoulder_curl"));

// 7. Hunching shoulders upward triggers shoulder_shrug
for (let i = 0; i < 15; i++) {
  t += 200;
  analyzer.analyzeFrame(upright, uprightWorld, t);
}
const shrugged = makeLandmarks({ lx: 0.7, ly: 0.60, rx: 0.3, ry: 0.60 });
let shrugRes;
for (let i = 0; i < 20; i++) {
  t += 250;
  shrugRes = analyzer.analyzeFrame(shrugged, uprightWorld, t);
}
assert.equal(shrugRes.status, "bad_posture");
assert.ok(shrugRes.reasons.includes("shoulder_shrug"));

// 8. Out of frame for 5 seconds triggers absent status
t += 100;
assert.equal(analyzer.analyzeFrame(null, null, t).status, "temporarily_missing");
t += 4000;
assert.equal(analyzer.analyzeFrame(null, null, t).status, "temporarily_missing");
t += 1000;
assert.equal(analyzer.analyzeFrame(null, null, t).status, "absent");

console.log("All PostureAnalyzer tests passed.");
