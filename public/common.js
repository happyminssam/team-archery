// 진행자·참가자 화면이 함께 쓰는 도구
const TEAMS = [["빨강팀", "#e63946"], ["파랑팀", "#2f7fe0"], ["노랑팀", "#e0a800"], ["초록팀", "#1f9d55"], ["보라팀", "#8b4fd8"], ["주황팀", "#f07a1a"], ["하늘팀", "#11a5b8"], ["분홍팀", "#e0479e"]];
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rid = () => Math.random().toString(36).slice(2, 9);
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const teamName = i => (TEAMS[i] ? TEAMS[i][0] : "");
const teamColor = i => (TEAMS[i] ? TEAMS[i][1] : "#6b7c72");
const sumShots = sh => sh.reduce((a, s) => a + s[0], 0);
const ringColor = s => (s >= 9 ? "#ffcc33" : s >= 7 ? "#e63946" : s >= 5 ? "#2f7fe0" : s >= 3 ? "#222" : s >= 1 ? "#f2f0e6" : "#bbb");
