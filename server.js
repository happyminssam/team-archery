// 팀 양궁 대결 - 실시간 서버
// 진행자 화면: /        참가자 화면: /play
const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const QRCode = require("qrcode");

const PORT = process.env.PORT || 3000;
const HOST_KEY = process.env.HOST_KEY || ""; // 설정하면 진행자 조작에 비밀번호가 필요해요

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

const pub = path.join(__dirname, "public");
app.use(express.static(pub, { index: false }));
app.get("/", (req, res) => res.sendFile(path.join(pub, "host.html")));
app.get("/play", (req, res) => res.sendFile(path.join(pub, "play.html")));
app.get("/healthz", (req, res) => res.send("ok"));
app.get("/qr.svg", async (req, res) => {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol).split(",")[0];
  const url = `${proto}://${req.get("host")}/play`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#10241a", light: "#ffffff" } });
  res.type("image/svg+xml").set("Cache-Control", "no-store").send(svg);
});

// ---------------- 게임 상태 ----------------
const rid = () => Math.random().toString(36).slice(2, 9);
const S = { gid: rid(), phase: "lobby", tc: 4, arrows: 5, assign: {} };
const players = new Map(); // pid -> { pid, name, shots: [[점수,x,y]], sockets: Set }
let feed = [], hits = [], endTimer = null;

const online = p => p.sockets.size > 0;
const sum = sh => sh.reduce((a, s) => a + s[0], 0);
const clean = s => String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "").trim().slice(0, 10) || "참가자";
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));

function totals() {
  const t = Array(S.tc).fill(0);
  for (const p of players.values()) { const k = S.assign[p.pid]; if (k != null && k < S.tc) t[k] += sum(p.shots); }
  return t;
}
function mvp() {
  let best = null;
  for (const p of players.values()) {
    if (S.assign[p.pid] == null) continue;
    const s = sum(p.shots);
    if (!best || s > best.score) best = { name: p.name, score: s, team: S.assign[p.pid] };
  }
  return best && best.score > 0 ? best : null;
}
function smallestTeam() {
  const c = Array(S.tc).fill(0);
  for (const p of players.values()) { const k = S.assign[p.pid]; if (online(p) && k != null && k < S.tc) c[k]++; }
  const m = Math.min(...c), opts = c.map((v, i) => (v === m ? i : -1)).filter(i => i >= 0);
  return opts[Math.floor(Math.random() * opts.length)];
}
function split() {
  const arr = [...players.values()].filter(online);
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  const off = Math.floor(Math.random() * S.tc);
  S.assign = {};
  arr.forEach((p, i) => (S.assign[p.pid] = (i + off) % S.tc));
  S.phase = "teams";
}
function clearShots() { for (const p of players.values()) p.shots = []; feed = []; hits = []; }
function checkDone() {
  clearTimeout(endTimer);
  if (S.phase !== "play") return;
  const act = [...players.values()].filter(p => online(p) && S.assign[p.pid] != null);
  if (act.length && act.every(p => p.shots.length >= S.arrows)) {
    endTimer = setTimeout(() => { if (S.phase === "play") { S.phase = "end"; broadcast(); } }, 1800);
  }
}
function snapshot() {
  return {
    gid: S.gid, phase: S.phase, tc: S.tc, arrows: S.arrows,
    totals: totals(), mvp: mvp(), feed, hits, needKey: !!HOST_KEY,
    players: [...players.values()].map(p => ({ pid: p.pid, name: p.name, team: S.assign[p.pid] ?? null, shots: p.shots, online: online(p) }))
  };
}
let bT = null;
function broadcast() { if (bT) return; bT = setTimeout(() => { bT = null; io.emit("state", snapshot()); }, 120); }

// ---------------- 접속 처리 ----------------
io.on("connection", sock => {
  sock.emit("state", snapshot());

  sock.on("join", (d, ack) => {
    const pid = String((d && d.pid) || "");
    if (!/^[a-z0-9]{4,20}$/.test(pid)) return ack && ack({ ok: false });
    let p = players.get(pid);
    if (!p) { p = { pid, name: clean(d.name), shots: [], sockets: new Set() }; players.set(pid, p); }
    p.name = clean(d.name);
    p.sockets.add(sock.id);
    sock.data.pid = pid;
    if (S.phase !== "lobby" && S.assign[pid] == null) S.assign[pid] = smallestTeam();
    broadcast();
    ack && ack({ ok: true });
  });

  sock.on("shot", (d, ack) => {
    const p = players.get(sock.data.pid);
    if (!p || !d || S.phase !== "play" || d.gid !== S.gid || S.assign[p.pid] == null || p.shots.length >= S.arrows) return ack && ack({ ok: false });
    const s = [Math.round(num(d.s, 0, 10)), Math.round(num(d.x, -2, 2) * 100) / 100, Math.round(num(d.y, -2, 2) * 100) / 100];
    p.shots.push(s);
    feed.unshift({ name: p.name, team: S.assign[p.pid], s: s[0] }); feed = feed.slice(0, 8);
    hits.push({ x: s[1], y: s[2], team: S.assign[p.pid] }); if (hits.length > 150) hits.shift();
    checkDone(); broadcast();
    ack && ack({ ok: true, n: p.shots.length });
  });

  sock.on("host", (d, ack) => {
    d = d || {};
    if (HOST_KEY && d.key !== HOST_KEY) return ack && ack({ ok: false, err: "key" });
    switch (d.type) {
      case "settings":
        if (S.phase === "play") break;
        if (d.tc != null) { S.tc = num(d.tc, 2, 8) | 0; if (S.phase === "teams") split(); }
        if (d.arrows != null) S.arrows = num(d.arrows, 1, 10) | 0;
        break;
      case "split": split(); break;
      case "start": S.gid = rid(); S.phase = "play"; clearShots(); break;
      case "end": clearTimeout(endTimer); S.phase = "end"; break;
      case "again": S.phase = "teams"; clearShots(); break;
      case "reset":
        S.phase = "lobby"; S.assign = {}; S.gid = rid(); clearShots();
        for (const [k, p] of players) if (!online(p)) players.delete(k);
        break;
    }
    broadcast();
    ack && ack({ ok: true });
  });

  sock.on("disconnect", () => {
    const p = players.get(sock.data.pid);
    if (!p) return;
    p.sockets.delete(sock.id);
    if (!online(p) && S.phase === "lobby") players.delete(p.pid);
    checkDone(); broadcast();
  });
});

server.listen(PORT, () => console.log(`팀 양궁 대결 서버 실행 중: http://localhost:${PORT}`));
