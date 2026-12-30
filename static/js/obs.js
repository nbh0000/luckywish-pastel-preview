/* 럭키위시 OBS 오버레이: /obs/feed 를 주기적으로 조회해 결제 알림·시크릿 축하·결제 목록·채팅 로그를 그린다 */
(function () {
  'use strict';
  var C = window.OBS || {};
  var after = -1;
  var config = { duration: 6, sound: true };
  var queue = [];
  var showing = false;
  var build = '';
  var failCount = 0;
  var preview = document.body.classList.contains('is-preview');
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var won = function (n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; };
  var at = function (nick) { nick = String(nick || ''); return nick === '익명' || nick.charAt(0) === '@' ? nick : '@' + nick; };

  // ===== 소리: 파일 없이 WebAudio =====
  var audio = null;
  function ctx() {
    // 2026-12-21 방송 PC에서 알림음이 16ms마다 끊겨 '지지직' 깨지던 문제: 재생 버퍼를 넉넉하게(playback)
    if (!audio) {
      var AC = window.AudioContext || window.webkitAudioContext;
      try { audio = new AC({ latencyHint: 'playback' }); } catch (e) { audio = new AC(); }
    }
    if (audio.state === 'suspended') audio.resume();
    return audio;
  }
  // 효과음은 실시간으로 합성하지 않고 OfflineAudioContext 로 먼저 완성한 뒤 버퍼 하나로 재생한다.
  // (실시간 합성은 PC가 바쁠 때 계산이 밀려 소리가 잘게 끊긴다.) rec(초) → 그 위에 그리기 → play(a)
  function rec(sec) {
    var live = ctx(), OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return live;
    var off = new OAC(1, Math.ceil(live.sampleRate * sec), live.sampleRate);
    off._at = live.currentTime;
    return off;
  }
  function play(off) {
    if (off._at == null) return; // 오프라인 미지원: 이미 실시간으로 걸었음
    var done = function (buf) {
      var live = ctx(), now = live.currentTime, src = live.createBufferSource();
      src.buffer = buf; src.connect(live.destination);
      if (now <= off._at) src.start(off._at); else if (now - off._at < buf.duration) src.start(now, now - off._at);
    };
    var r = off.startRendering(function () {});
    if (r && r.then) r.then(done, function () {}); else off.oncomplete = function (e) { done(e.renderedBuffer); };
  }
  function tone(a, freq, start, len, type, vol) {
    var o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + len);
    o.connect(g).connect(a.destination);
    o.start(start); o.stop(start + len + 0.05);
  }
  // ===== 2026-12-03 럭키위시 전용 소리로 전부 교체 (깅모지와 겹치지 않게): 오르골·종소리 음색, D장조·3/4 왈츠 =====
  // 종소리 한 음: 기본음 + 비정수배 배음(유리종 느낌)
  function bell(a, freq, start, len, vol) {
    tone(a, freq, start, len, 'sine', vol);
    tone(a, freq * 2.76, start, len * 0.45, 'sine', vol * 0.32);
    tone(a, freq * 5.4, start, len * 0.18, 'sine', vol * 0.12);
  }
  // 결제: 오르골 '띠링-링' 세 음 (D6 → A5 → F#6)
  // 2026-12-09 시크릿 날개: 깃털을 부채꼴로 펼친 금빛 날개 한 쪽 (side: l | r)
  function wingHtml(side) {
    var h = '';
    for (var layer = 0; layer < 2; layer++) {
      var n = layer ? 7 : 10;
      for (var i = 0; i < n; i++) {
        var len = (layer ? 150 : 232) - i * (layer ? 11 : 13);
        var ang = (layer ? -34 : -58) + i * (layer ? 11 : 12.5);
        h += '<i class="' + (layer ? 'in' : 'out') + '" style="--l:' + len + 'px;--a:' + ang + 'deg;--d:' + (240 + i * 45 + layer * 160) + 'ms"></i>';
      }
    }
    return '<span class="secret-wing ' + side + '" aria-hidden="true"><span class="secret-wing-in">' + h + '</span></span>';
  }
  // 시크릿 등장음: 날갯짓 바람 두 번 + 아래에서 위로 훑는 하프 + 높은 종 화음
  function wingSound() {
    if (!config.sound) return;
    try {
      var a = rec(3.8), t = a.currentTime + 0.02;
      noise(a, t, 0.5, 0.07, 500); noise(a, t + 0.55, 0.45, 0.06, 700);
      [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66, 1479.98, 1760, 2349.32, 2959.96, 3520].forEach(function (f, i) { bell(a, f, t + 0.05 + i * 0.055, 1.1, 0.1); });
      [1174.66, 1479.98, 1760, 2349.32].forEach(function (f) { bell(a, f, t + 0.78, 2.4, 0.09); });
      tone(a, 146.83, t + 0.78, 1.6, 'triangle', 0.1);
      play(a);
    } catch (e) { /* 오디오를 못 쓰는 환경 */ }
  }
  // 2026-12-09 사용자 요청 "노래 다르게(깅모지와)": 시크릿 전용 브금. 오르골 왈츠 대신 4/4 행진 팡파르(C장조, BPM 150) — 금관 멜로디 · 종 아르페지오 · 북
  function secretBgm(sec) {
    if (!config.sound) return;
    try {
      var a = rec(sec + 4), t0 = a.currentTime + 1.3, b = 60 / 150, bars = Math.max(2, Math.round(sec / (b * 4)));
      var C = 261.63, D = 293.66, E = 329.63, F = 349.23, G = 392, A = 440, B = 493.88;
      var brass = function (f, st, len, v) { tone(a, f, st, len, 'sawtooth', v * 0.3); tone(a, f, st, len, 'triangle', v); tone(a, f / 2, st, len, 'triangle', v * 0.5); };
      var mel = [ // 4마디 반복 [음, 시작 박, 길이 박]
        [[G * 2, 0, .5], [C * 4, .5, .5], [E * 4, 1, 1], [D * 4, 2, .5], [C * 4, 2.5, .5], [G * 2, 3, 1]],
        [[B * 2, 0, .5], [D * 4, .5, .5], [G * 4, 1, 1.5], [D * 4, 2.5, .5], [B * 2, 3, 1]],
        [[A * 2, 0, .5], [C * 4, .5, .5], [E * 4, 1, 1], [D * 4, 2, .5], [C * 4, 2.5, .5], [A * 2, 3, 1]],
        [[F * 2, 0, .5], [A * 2, .5, .5], [C * 4, 1, 1], [D * 4, 2, 1], [E * 4, 3, 1]]];
      var chord = [[C, E, G], [G / 2, B / 2, D], [A / 2, C, E], [F / 2, A / 2, C]];
      for (var bar = 0; bar < bars; bar++) {
        var bt = t0 + bar * 4 * b, last = bar === bars - 1, ch = chord[bar % 4];
        if (last) { // 마지막 마디: 길게 울리는 으뜸화음 + 종
          [C * 2, E * 2, G * 2, C * 4].forEach(function (f) { brass(f, bt, b * 3.6, 0.07); bell(a, f * 2, bt, b * 3.6, 0.05); });
          tone(a, C / 2, bt, b * 3.6, 'triangle', 0.16); noise(a, bt, 1.2, 0.04, 7000);
          break;
        }
        mel[bar % 4].forEach(function (m) { brass(m[0], bt + m[1] * b, m[2] * b * 0.92, 0.085); });
        for (var k = 0; k < 8; k++) bell(a, ch[k % 3] * 4, bt + k * b / 2, b * 0.6, 0.035); // 종 아르페지오
        for (var q = 0; q < 4; q++) {
          tone(a, ch[0] / 2, bt + q * b, b * 0.45, 'triangle', 0.15);      // 베이스
          tone(a, 70, bt + q * b, 0.16, 'sine', 0.3);                        // 큰북
          if (q % 2) noise(a, bt + q * b, 0.12, 0.06, 2500);                 // 작은북
          noise(a, bt + q * b + b / 2, 0.04, 0.025, 9000);                   // 심벌
        }
      }
      play(a);
    } catch (e) {}
  }
  function chime() {
    if (!config.sound) return;
    try {
      var a = rec(1.8), t = a.currentTime + 0.02;
      bell(a, 1174.66, t, 0.9, 0.2);
      bell(a, 880, t + 0.09, 0.9, 0.16);
      bell(a, 1479.98, t + 0.2, 1.3, 0.2);
      play(a);
    } catch (e) { /* 오디오를 못 쓰는 환경 */ }
  }
  // 시크릿: 클로버 네 잎처럼 네 번 반짝 내려왔다가 올라가는 종소리
  function sparkleSound() {
    if (!config.sound) return;
    try {
      var a = rec(1.6), t = a.currentTime + 0.02;
      [2349.32, 1975.53, 1760, 1479.98].forEach(function (f, i) { bell(a, f, t + i * 0.09, 0.5, 0.1); });
      [1479.98, 1760, 2217.46, 2959.96].forEach(function (f, i) { bell(a, f, t + 0.42 + i * 0.08, 0.9, 0.09); });
      play(a);
    } catch (e) { /* 오디오를 못 쓰는 환경 */ }
  }

  // ===== 시크릿 축하 사운드 — 직접 만든 멜로디, 파일 없음 =====
  function noise(a, start, len, vol, hp) {
    var n = Math.floor(a.sampleRate * len), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    var src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = 'highpass'; f.frequency.value = hp || 6000;
    g.gain.setValueAtTime(vol, start); g.gain.exponentialRampToValueAtTime(0.0001, start + len);
    src.connect(f).connect(g).connect(a.destination); src.start(start); src.stop(start + len + 0.02);
  }
  // 축하음: 행운의 종 — 낮은 종 두 번 '댕-댕' 뒤 D장조 화음이 활짝 + 하프 글리산도
  function fanfare() {
    if (!config.sound) return;
    try {
      var a = rec(2.8), t = a.currentTime + 0.02;
      bell(a, 293.66, t, 1.2, 0.22); bell(a, 440, t + 0.28, 1.2, 0.2);
      [587.33, 739.99, 880, 1174.66].forEach(function (f) { tone(a, f, t + 0.6, 1.8, 'triangle', 0.06); bell(a, f * 2, t + 0.6, 1.2, 0.05); });
      [587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.51, 1479.98, 1760, 2349.32].forEach(function (f, i) { tone(a, f, t + 0.6 + i * 0.035, 0.5, 'sine', 0.05); });
      noise(a, t + 0.6, 0.9, 0.03, 9000);
      play(a);
    } catch (e) {}
  }
  // 축하 브금: 약 10초 오르골 왈츠(3/4, BPM 132) — 종소리 멜로디 · 쿵짝짝 반주 · 탬버린, 끝은 페이드
  function celebrateBgm(sec) {
    if (!config.sound) return;
    try {
      var a = rec(sec + 4), t0 = a.currentTime + 1.3, b = 60 / 132, bars = Math.max(1, Math.round(sec / (b * 3)));
      var N = { D4: 293.66, E4: 329.63, Fs4: 369.99, G4: 392, A4: 440, B4: 493.88, Cs5: 554.37, D5: 587.33, E5: 659.25, Fs5: 739.99, G5: 783.99, A5: 880, B5: 987.77, D6: 1174.66 };
      var mel = [ // 4마디 반복 [음, 시작 박, 길이 박]
        [['Fs5', 0, 1], ['A5', 1, 1], ['D6', 2, 1]],
        [['B5', 0, 2], ['A5', 2, 1]],
        [['G5', 0, 1], ['B5', 1, 1], ['E5', 2, 1]],
        [['Fs5', 0, 1.5], ['E5', 1.5, .5], ['D5', 2, 1]]];
      var harm = [['D4', 'Fs4', 'A4'], ['G4', 'B4', 'D5'], ['E4', 'G4', 'B4'], ['A4', 'Cs5', 'E5']];
      var bass = [146.83, 196, 164.81, 220];
      for (var bar = 0; bar < bars; bar++) {
        var bt = t0 + bar * 3 * b, fade = bar >= bars - 1 ? 0.5 : 1;
        mel[bar % 4].forEach(function (m) { bell(a, N[m[0]], bt + m[1] * b, m[2] * b * 1.4, 0.11 * fade); });
        tone(a, bass[bar % 4], bt, b * 0.9, 'triangle', 0.17 * fade);
        for (var k = 1; k < 3; k++) {
          harm[bar % 4].forEach(function (n) { tone(a, N[n], bt + k * b, b * 0.4, 'triangle', 0.03 * fade); });
          noise(a, bt + k * b, 0.07, 0.04 * fade, 8000);
        }
      }
      play(a);
    } catch (e) {}
  }
  // 2026-12-04 시크왕 수여: 북소리 세 번 → 금관 팡파르(다-다-다-단) → 높은 종 화음
  function kingSound() {
    if (!config.sound) return;
    try {
      var a = rec(3.2), t = a.currentTime + 0.02;
      [0, 0.22, 0.44].forEach(function (d) { tone(a, 65.41, t + d, 0.35, 'sine', 0.42); noise(a, t + d, 0.12, 0.05, 1200); });
      var brass = function (f, st, len, v) { tone(a, f, st, len, 'sawtooth', v * 0.35); tone(a, f, st, len, 'triangle', v); tone(a, f / 2, st, len, 'triangle', v * 0.6); };
      [[392, 0], [392, 0.16], [392, 0.32], [523.25, 0.5]].forEach(function (n, i) { brass(n[0], t + 0.75 + n[1], i === 3 ? 1.6 : 0.14, 0.09); brass(n[0] * 1.26, t + 0.75 + n[1], i === 3 ? 1.6 : 0.14, 0.05); });
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f) { bell(a, f * 2, t + 1.25, 1.6, 0.06); });
      noise(a, t + 1.25, 1.2, 0.035, 9000);
      play(a);
    } catch (e) {}
  }
  // 시크릿: 10초 동안 특수효과 10종 전부를 평소보다 촘촘히 뿌린다 (관리자 토글과 따로)
  var partyTimers = [];
  function party(ms) {
    partyTimers.forEach(clearInterval); partyTimers = [];
    Object.keys(FX).forEach(function (k) {
      for (var i = 0; i < 3; i++) FX[k][1]();
      partyTimers.push(setInterval(FX[k][1], Math.max(90, FX[k][0] / 3)));
    });
    document.body.classList.add('party');
    setTimeout(function () { partyTimers.forEach(clearInterval); partyTimers = []; document.body.classList.remove('party'); }, ms);
  }

  // 대폭발 효과음: 큰 종 + 아래에서 위로 쏟아지는 종소리 + 반짝 (2026-12-03 럭키위시 전용으로 교체)
  function megaSound() {
    if (!config.sound) return;
    try {
      var a = rec(2.6), t = a.currentTime + 0.02;
      bell(a, 146.83, t, 2, 0.3); tone(a, 73.42, t, 1, 'sine', 0.4);
      [587.33, 739.99, 880, 1174.66, 1479.98, 1760, 2349.32, 2959.96].forEach(function (f, i) { bell(a, f, t + 0.15 + i * 0.07, 0.8, 0.08); });
      [587.33, 739.99, 880, 1174.66].forEach(function (f) { tone(a, f, t + 0.8, 1.8, 'triangle', 0.06); });
      noise(a, t + 0.8, 1.2, 0.03, 9000);
      play(a);
    } catch (e) { /* 오디오를 못 쓰는 환경 */ }
  }
  // 화면 전체가 4초 동안 터지는 연출: 섬광 → 회전 빛줄기 → 충격파 3겹 → 큰 글자 → 불꽃놀이 7번 → 색종이
  function mega(stage, ev) {
    var host = document.createElement('div');
    host.className = 'mega';
    host.innerHTML = '<i class="mega-flash"></i><i class="mega-rays"></i><i class="mega-ring r1"></i><i class="mega-ring r2"></i><i class="mega-ring r3"></i>' +
      '<div class="mega-text">' + (C.logo ? '<img class="mega-logo" src="' + esc(C.logo) + '" alt="">' : '') + '<b>' + esc(ev.summary || '럭키위시 대박!!') + '</b><i class="mega-hearts">♥ ♥ ♥</i></div>';
    var colors = ['#f4a6b4', '#ff8fb0', '#fffaf2', '#f7ede0', '#ffffff', '#ec93a5', '#ffe7a3'];
    for (var i = 0; i < 140; i++) {
      var c = document.createElement('i');
      c.className = 'mega-confetti' + (i % 3 === 0 ? ' heart' : (i % 3 === 1 ? ' round' : ''));
      var ang = Math.random() * Math.PI * 2, dist = 300 + Math.random() * 700;
      c.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      c.style.setProperty('--dy', Math.round(Math.sin(ang) * dist * 0.8 - 200) + 'px');
      c.style.setProperty('--fall', Math.round(500 + Math.random() * 700) + 'px');
      c.style.setProperty('--rot', Math.round(360 + Math.random() * 1080) + 'deg');
      c.style.background = colors[i % colors.length];
      c.style.animationDelay = Math.round(Math.random() * 220) + 'ms';
      host.appendChild(c);
    }
    function firework(x, y, delay, color) {
      setTimeout(function () {
        var fw = document.createElement('div');
        fw.className = 'mega-fw'; fw.style.left = x + '%'; fw.style.top = y + '%';
        for (var k = 0; k < 28; k++) {
          var sp = document.createElement('i');
          var a2 = (k / 28) * Math.PI * 2;
          sp.style.setProperty('--dx', Math.round(Math.cos(a2) * 230) + 'px');
          sp.style.setProperty('--dy', Math.round(Math.sin(a2) * 230) + 'px');
          sp.style.background = color; sp.style.boxShadow = '0 0 12px ' + color;
          fw.appendChild(sp);
        }
        host.appendChild(fw);
        setTimeout(function () { fw.remove(); }, 1400);
      }, delay);
    }
    firework(22, 26, 350, '#ffe7a3'); firework(78, 22, 700, '#ff8fb0'); firework(30, 62, 1150, '#fffaf2');
    firework(72, 58, 1500, '#f4a6b4'); firework(50, 18, 1900, '#ffffff'); firework(18, 44, 2300, '#ec93a5'); firework(84, 40, 2600, '#ffe7a3');
    stage.appendChild(host);
    burst(host, 40, 620); burst(host, 30, 760);
    setTimeout(function () { burst(host, 30, 560); }, 800);
    setTimeout(function () { burst(host, 24, 480); }, 1700);
    document.body.classList.add('mega-shake');
    setTimeout(function () { document.body.classList.remove('mega-shake'); }, 700);
    megaSound();
    return host;
  }


  // ===== 뽑기 (2026-11-05): 캡슐 머신 → 손잡이 돌림 → 캡슐 툭 → 열리면서 상품 공개 =====
  function gacha(stage, ev) {
    var rar = ev.rarity || 0, tier = ['당첨', '레어', '전설'][rar];
    var nick = ev.nickname ? at(ev.nickname) : '';
    var host = document.createElement('div');
    host.className = 'gacha r' + rar;
    var balls = '';
    var cols = ['#f4a6b4', '#fffaf2', '#ffd36b', '#ec93a5', '#bfe3ff', '#ffe6ec', '#c9f0d2'];
    var spots = [[6, 66], [26, 70], [46, 68], [66, 70], [82, 62], [14, 46], [34, 50], [54, 48], [74, 44], [24, 28], [44, 30], [62, 26], [36, 10], [8, 82]];
    for (var i = 0; i < spots.length; i++) balls += '<i style="--c:' + cols[i % cols.length] + ';--x:' + spots[i][0] + '%;--y:' + spots[i][1] + '%;--d:' + (i * 70) + 'ms"></i>';
    host.innerHTML =
      '<div class="gacha-rays"></div>' +
      '<div class="gacha-machine"><div class="gacha-dome">' + balls + '</div><div class="gacha-body"><span class="gacha-brand">LUCKYWISH</span><i class="gacha-knob"></i><i class="gacha-chute"></i></div></div>' +
      '<div class="gacha-cap"><i class="cap-top"></i><i class="cap-bot"></i></div>' +
      '<div class="gacha-card"><span class="gacha-tier">' + (ev.slot ? ev.slot + '번 · ' : '') + tier + '!</span><b class="gacha-name">' + esc(ev.summary || '') + '</b>' +
        /* 2026-11-19 사용자 요청: 당첨 카드에서 닉네임 줄(@구매 고객 님) 제거 */
        '<span class="gacha-left">남은 뽑기 ' + (ev.count || 0) + '개</span></div>';
    stage.appendChild(host);
    try { chime(); } catch (e) {}
    setTimeout(function () {
      burst(host.querySelector('.gacha-card'), rar === 2 ? 46 : (rar === 1 ? 32 : 20), rar === 2 ? 640 : 480);
      if (rar === 2) { setTimeout(function () { burst(host.querySelector('.gacha-card'), 36, 560); }, 600); try { megaSound(); } catch (e) {} }
      else { try { sparkleSound(); } catch (e) {} }
    }, 3100);
    return host;
  }

  // ===== 결제 알림 · 시크릿 축하 (화면 아래쪽, 유튜브 채팅창 바로 위) =====
  function titleHtml(ev) {
    var t = esc(ev.title), nick = esc(ev.nickname);
    return nick ? t.split(nick).join('<b>' + nick + '</b>') : t;
  }
  function finish(el, ms, done) {
    setTimeout(function () {
      el.classList.add('leave');
      setTimeout(function () {
        el.remove(); showing = false;
        if (done) try { done(); } catch (e) {}
        // 남은 알림이 없으면 '대기 중' 표시로 돌아간다 (2026-11-05 사용자 요청)
        if (!queue.length) { var st = document.querySelector('[data-stage]'); if (st) st.classList.remove('busy'); }
        setTimeout(showNext, 250);
      }, 450);
    }, ms);
  }
  function burst(host, count, spread) {
    var shapes = ['clover', 'spark', 'dot']; // 2026-11-29 럭키위시: 하트 대신 클로버
    for (var i = 0; i < count; i++) {
      var p = document.createElement('i');
      var ang = Math.random() * Math.PI * 2, dist = spread * (0.45 + Math.random() * 0.75);
      p.className = 'pop pop-' + shapes[i % 3]; // 2026-11-05 특수효과(.fx-*)와 이름이 겹쳐 pop-* 로 분리
      p.style.left = (35 + Math.random() * 30) + '%';
      p.style.top = (35 + Math.random() * 30) + '%';
      p.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      p.style.setProperty('--dy', Math.round(Math.sin(ang) * dist * 0.55 - 40) + 'px');
      p.style.setProperty('--s', (0.6 + Math.random() * 0.9).toFixed(2));
      p.style.animationDelay = Math.round(Math.random() * 260) + 'ms';
      host.appendChild(p);
    }
  }
  // ===== 뽑기 번호판 (2026-11-06): 관리자에서 '뽑기 시작'을 누르면 1~N 번이 뜨고, 고른 번호가 열린다 =====
  var gbData = null, gbServer = null, gbPending = {}, gbPicked = 0, gbKey = '';
  // 서버 값. 한 번 뽑으면 서버에서 번호판이 닫히지만, 고른 칸 반짝임·기계 연출이 끝날 때까지는 마지막 판을 남겨 둔다 (2026-11-06 "한번 하고나면 닫혀야해")
  function renderBoard(b, force) {
    gbServer = b || null;
    drawBoard(b || (Object.keys(gbPending).length || gbPicked ? gbData : null), force);
  }
  function drawBoard(b, force) {
    gbData = b || null;
    var box = document.querySelector('.gboard');
    if (!b) { if (box) box.hidden = true; gbKey = ''; return; }
    var key = JSON.stringify(b) + '|' + Object.keys(gbPending).join(',') + '|' + gbPicked;
    if (box && !force && key === gbKey) return;
    gbKey = key;
    if (!box) { box = document.createElement('section'); box.className = 'gboard'; document.body.appendChild(box); }
    box.hidden = false;
    var cols = Math.max(6, Math.min(13, Math.ceil(Math.sqrt(b.total * 2.4))));
    var left = b.left, cells = '';
    b.slots.forEach(function (s) {
      var no = s[0], open = s.length > 1 && !gbPending[no];
      if (s.length > 1 && gbPending[no]) left++;
      cells += open
        ? '<i class="gb-cell is-open" data-no="' + no + '"><b>' + no + '</b><small>' + esc(s[1]) + '</small></i>'
        : '<i class="gb-cell' + (gbPicked === no ? ' is-picked' : '') + '" data-no="' + no + '"><b>' + no + '</b></i>';
    });
    box.style.setProperty('--cols', cols);
    box.innerHTML = '<header class="gb-head"><strong>번호 뽑기</strong><span>남은 ' + left + ' / ' + b.total + '</span></header><div class="gb-grid">' + cells + '</div>';
  }
  // ===== 여러 장 뽑기 결과 모아 보기 (2026-12-28) =====
  // cards 는 이벤트 하나(= 개봉 완료 한 번)에서 뽑힌 카드뿐이라 다른 고객·앞선 뽑기·안 뽑힌 카드는 섞이지 않는다
  function tarotSum(t, cards, tn) {
    var W = window.innerWidth, H = window.innerHeight, n = cards.length, THANKS = '구매해 주셔서 감사합니다';
    var gap = Math.round(Math.min(W, H) * 0.018), cap = Math.min(W * 0.34, H * 0.27), best = { w: 0, c: 1 };
    for (var c = 1; c <= n; c++) {
      var r = Math.ceil(n / c), w = Math.min(cap, (W * 0.9 - gap * (c - 1)) / c, (H * 0.76 - gap * (r - 1)) / r / 1.5);
      if (w > best.w + 0.5) best = { w: w, c: c };
    }
    var el = document.createElement('section'), h = '';
    el.className = 'tarot-sum';
    el.style.setProperty('--sw', Math.floor(best.w) + 'px'); el.style.setProperty('--sgap', gap + 'px'); el.style.setProperty('--scols', best.c);
    if (best.w >= Math.max(100, Math.min(W, H) * 0.12)) {
      cards.forEach(function (c, i) {
        h += '<li class="ts-card' + (c.win ? ' is-win' : '') + '" style="--i:' + Math.min(i, 20) + '"><span class="tarot-frame"></span><span class="ts-no">No. ' + c.slot + '</span>' +
          (c.win ? '<span class="ts-tag">당첨</span>' : '') + '<b class="ts-name">' + (c.win ? esc(c.name) : THANKS) + '</b></li>';
      });
      h = '<ul class="ts-cards">' + h + '</ul>';
    } else {
      // 카드로 놓으면 글씨를 읽을 수 없을 만큼 많을 때: 같은 결과끼리 묶고 번호를 모두 적는다 (당첨 먼저)
      var by = {}, keys = [];
      cards.forEach(function (c) { var k = (c.win ? '1' : '0') + (c.win ? c.name : ''); if (!by[k]) { by[k] = []; keys.push(k); } by[k].push(c.slot); });
      keys.sort(function (a, b) { return b.charAt(0) - a.charAt(0); }).forEach(function (k) {
        h += '<li class="' + (k.charAt(0) === '1' ? 'is-win' : '') + '"><b>' + esc(k.charAt(0) === '1' ? k.slice(1) : THANKS) + '</b><em>' + by[k].length + '장</em><span>' +
          by[k].sort(function (a, b) { return a - b; }).map(function (s) { return '<i>' + s + '</i>'; }).join(' ') + '</span></li>';
      });
      h = '<ul class="ts-list">' + h + '</ul>';
    }
    el.innerHTML = '<p class="tarot-left">' + (tn ? '<span class="tarot-who">' + esc(at(tn)) + '</span> ' : '') + '뽑은 카드 <b>' + n + '</b>장</p>' + h;
    t.classList.add('is-sum');
    t.appendChild(el);
    // 긴 상품 이름은 카드 안에 다 들어갈 때까지 글씨를 줄인다
    el.querySelectorAll('.ts-card').forEach(function (card) {
      var nm = card.querySelector('.ts-name'), fs = parseFloat(getComputedStyle(nm).fontSize);
      while (fs > 9 && (card.scrollHeight > card.clientHeight || nm.scrollWidth > nm.clientWidth)) { fs -= 1; nm.style.fontSize = fs + 'px'; }
    });
    var list = el.querySelector('.ts-list');
    if (list) for (var f = Math.max(16, Math.round(Math.min(W, H) * 0.036)); f >= 9; f--) { list.style.fontSize = f + 'px'; if (list.offsetHeight <= H * 0.8) break; }
  }
  function showNext() {
    if (showing || !queue.length) return;
    showing = true;
    var ev = queue.shift();
    var stage = document.querySelector('[data-stage]');
    stage.classList.add('busy');
    if (ev.type === 'mega') {
      finish(mega(stage, ev), 4200);
      return;
    }
    if (ev.type === 'gacha') {
      var after2 = function () { delete gbPending[ev.slot]; gbPicked = 0; document.body.classList.remove('gb-hide'); renderBoard(gbServer, true); };
      var run = function () { finish(gacha(stage, ev), (ev.rarity === 2 ? 8200 : 7200), after2); };
      var cell = ev.slot && document.querySelector('.gboard:not([hidden]) [data-no="' + ev.slot + '"]');
      if (cell) {
        // 번호판에서 고른 칸이 반짝 → 번호판이 내려가고 → 기계 연출 (2026-11-06 사용자 요청)
        gbPicked = ev.slot; drawBoard(gbData, true);
        try { chime(); } catch (e) {}
        setTimeout(function () { document.body.classList.add('gb-hide'); setTimeout(run, 380); }, 1700);
      } else run();
      return;
    }
    if (ev.type === 'tarot') {
      // 2026-12-13 고객 요청 수정: 배경을 가리지 않는 반투명 카드판이 쫙 깔리고 → 빠르게 한 장씩 자동으로 열리며 → 가운데 결과 카드
      var cards = (ev.cards || []).slice(), n = cards.length; // 2026-12-13: 금액만큼 전부 (10장 제한 없앰)
      if (!n) { showing = false; setTimeout(showNext, 50); return; }
      var tn = ev.nickname && ev.nickname !== '구매 고객' ? ev.nickname : '';
      var W = window.innerWidth, H = window.innerHeight, tall = H > W;
      // 카드판: 한 판 size장(기본 30), 번호는 1~30 → 31~60 … 이어진다. 이미 깐 칸은 까진 채로 다시 나온다 (2026-12-13)
      var bd = ev.board || {}, size = Math.max(10, Math.min(60, bd.size || 30)), deckN = bd.total > 0 ? bd.total : size;
      var opened = {}; (bd.opened || []).forEach(function (o) { opened[o.slot] = o; });
      var free0 = []; // 슬롯 번호가 없는 옛 기록·미리보기용: 첫 판 빈 칸에 아무렇게나
      cards.forEach(function (c) { if (!c.slot) { var f; do { f = 1 + Math.floor(Math.random() * deckN); } while (opened[f] || free0.indexOf(f) >= 0); free0.push(f); c.slot = f; } });
      var best = null; // 화면 비율에 맞춰 카드가 가장 크게 보이는 줄 수
      for (var cc = 3; cc <= size; cc++) {
        var rr = Math.ceil(size / cc), g0 = Math.round(Math.min(W, H) * 0.012);
        var w0 = Math.min((W * 0.9 - g0 * (cc - 1)) / cc, (H * 0.74 - g0 * (rr - 1)) / rr / 1.5);
        if (!best || w0 > best.w) best = { c: cc, w: w0, g: g0 };
      }
      var cols = best.c, gap = best.g, tw = Math.floor(best.w), th = Math.round(tw * 1.5);
      var t = document.createElement('div');
      t.className = 'tarot-show';
      t.style.setProperty('--tw', tw + 'px'); t.style.setProperty('--th', th + 'px'); t.style.setProperty('--gap', gap + 'px'); t.style.setProperty('--cols', cols);
      t.style.setProperty('--pw', Math.round(Math.min(W * 0.42, H * 0.5 / 1.5)) + 'px');
      t.innerHTML = '<p class="tarot-range"></p><div class="tarot-board"></div>' +
        '<p class="tarot-left">' + (tn ? '<span class="tarot-who">' + esc(at(tn)) + '</span> ' : '') + '남은 카드 <b>' + n + '</b>장</p>';
      document.body.appendChild(t);
      var boardEl = t.querySelector('.tarot-board'), leftEl = t.querySelector('.tarot-left b'), curPage = -1;
      function drawPage(pg) {
        curPage = pg;
        var h = '', cnt = Math.max(1, Math.min(size, deckN - pg * size));
        t.querySelector('.tarot-range').textContent = (pg * size + 1) + ' ~ ' + (pg * size + cnt) + '번' + (deckN > size ? '  ·  전체 ' + deckN + '장' : '');
        for (var k = 0; k < cnt; k++) {
          var no = pg * size + k + 1, o = opened[no];
          h += '<div class="tarot-tile' + (o ? ' is-open ' + (o.win ? 'is-win' : 'is-miss') : '') + '" data-slot="' + no + '" style="--i:' + k + '"><div class="tarot-inner"><div class="tarot-face tarot-back"><img src="/static/img/tarot-back.webp" alt=""></div><div class="tarot-face tarot-front"><span class="tarot-frame"></span><span class="tarot-res">' + (o && o.win ? esc(o.name) : '') + '</span></div></div><span class="tarot-no">' + no + '</span></div>';
        }
        boardEl.innerHTML = h;
        boardEl.classList.remove('is-swap'); void boardEl.offsetWidth; boardEl.classList.add('is-swap');
      }
      drawPage(Math.floor((cards[0].slot - 1) / size));
      // 2026-12-16 고객 요청: 3만원 뽑기(타로)가 너무 빠름 → 훑는 시간·결과 카드 보여 주는 시간 모두 약 1.6배로
      var many = n > 10, SPIN = many ? 750 : 1100, SHOW_WIN = many ? 2600 : 3400, SHOW_MISS = many ? 1300 : 2300, at0 = 900; // 장 수가 많으면 조금 더 빨리
      var popTimes = [];
      cards.forEach(function (c, i) {
        if (i && Math.floor((c.slot - 1) / size) !== Math.floor((cards[i - 1].slot - 1) / size)) at0 += 1000; // 판이 넘어갈 때 잠깐
        popTimes.push(at0); at0 += SPIN + (c.win ? SHOW_WIN : SHOW_MISS) + 350;
      });
      cards.forEach(function (c, i) {
        setTimeout(function () {
          var pg = Math.floor((c.slot - 1) / size);
          if (pg !== curPage) drawPage(pg);
          var tileEls = boardEl.querySelectorAll('.tarot-tile:not(.is-open)'), target = boardEl.querySelector('[data-slot="' + c.slot + '"]');
          // 빠르게 여러 칸을 훑고 지나간 뒤 그 칸에 멈춘다
          var hops = 7;
          for (var h = 0; h < hops; h++) (function (h) {
            setTimeout(function () {
              var el = h === hops - 1 ? target : tileEls[Math.floor(Math.random() * tileEls.length)];
              if (!el || el.classList.contains('is-open')) return;
              el.classList.add('is-hot'); setTimeout(function () { if (el !== target) el.classList.remove('is-hot'); }, Math.round(SPIN / hops * 0.8));
              if (config.sound) try { var a = ctx(); tone(a, 880 + h * 60, a.currentTime + 0.01, 0.05, 'square', 0.015); } catch (e) {}
            }, h * (SPIN / hops));
          })(h);
          setTimeout(function () {
            opened[c.slot] = c;
            if (target) {
              target.classList.remove('is-hot'); target.classList.add('is-open', c.win ? 'is-win' : 'is-miss');
              target.querySelector('.tarot-res').textContent = c.win ? c.name : '';
            }
            leftEl.textContent = n - i - 1;
            var p = document.createElement('div');
            p.className = 'tarot-pop' + (c.win ? ' is-win' : '');
            p.innerHTML = '<p class="tarot-pop-no">No. ' + c.slot + '</p>' +
              '<div class="tarot-pop-card"><div class="tarot-inner"><div class="tarot-face tarot-back"><img src="/static/img/tarot-back.webp" alt=""></div>' +
              '<div class="tarot-face tarot-front"><span class="tarot-frame"></span>' +
              (c.win ? '<img class="tarot-clover" src="/static/img/tarot-clover.webp" alt=""><span class="tarot-tag">당첨</span><b class="tarot-prize">' + esc(c.name) + '</b>'
                     : '<span class="tarot-miss-ico">✦</span><b class="tarot-prize">구매해 주셔서<br>감사합니다</b>') +
              '</div></div></div>' +
              '<p class="tarot-pop-name">' + (tn ? esc(tn) : 'Lucky Wish') + '</p>';
            t.appendChild(p);
            setTimeout(function () { var pc = p.querySelector('.tarot-pop-card'); if (pc) pc.classList.add('is-open'); }, 120);
            if (c.win) { try { sparkleSound(); } catch (e) {} setTimeout(function () { burst(p, 26, 420); }, 380); }
            else if (config.sound) try { var a1 = ctx(); tone(a1, 523.25, a1.currentTime + 0.02, 0.2, 'triangle', 0.05); } catch (e) {}
            setTimeout(function () { p.classList.add('leave'); setTimeout(function () { p.remove(); }, 260); }, c.win ? SHOW_WIN : SHOW_MISS);
          }, SPIN);
        }, popTimes[i]);
      });
      // 2026-12-28 고객 요청: 1장은 마지막 카드까지 연 카드판 그대로 6초 멈춤.
      // 여러 장이면 마지막 카드가 사라지는 순간(at0 - 90) 바로, 이번에 뽑은 카드만 한 화면에 모아 보여 준다 (6초, 10장 넘으면 장당 0.2초씩 더, 최대 12초)
      var SUM_AT = n > 1 ? -90 : 0, SUM = n > 1 ? Math.min(12000, 6000 + Math.max(0, n - 10) * 200) : 6000;
      if (n > 1) setTimeout(function () { tarotSum(t, cards, tn); }, at0 + SUM_AT);
      finish(t, at0 + SUM_AT + SUM);
      return;
    }
    if (ev.type === 'king') {
      // 2026-12-04 고객 요청: 시크왕 수여 — 빛줄기 속에 왕관이 떨어져 내려앉고, 이름이 금빛으로 새겨진다 (12초)
      var kn = ev.nickname && ev.nickname !== '구매 고객' ? ev.nickname : '';
      var K_MS = 12000;
      var k = document.createElement('div');
      k.className = 'king-award';
      k.innerHTML = '<span class="king-veil"></span><span class="king-rays"></span>' +
        '<div class="king-crown-wrap"><span class="king-halo"></span><img class="king-crown" src="' + esc(C.crown || '/static/img/king-crown.webp') + '" alt=""><span class="king-ring r1"></span><span class="king-ring r2"></span><span class="king-ring r3"></span><span class="king-flash"></span></div>' +
        '<div class="king-plaque"><p class="king-kicker">Lucky Wish</p><p class="king-title">' + esc(ev.summary || '이달의 시크왕') + '</p>' +
        (kn ? '<p class="king-name"><span>' + esc(at(kn)) + '</span></p>' : '') +
        (ev.count > 0 ? '<p class="king-score">시크릿 <b>' + ev.count + '</b>번</p>' : '') + '</div>';
      var kst = document.querySelector('.king-stage');
      if (!kst) { kst = document.createElement('div'); kst.className = 'king-stage'; document.body.appendChild(kst); }
      kst.appendChild(k);
      kingSound();
      document.body.classList.add('king-on');
      setTimeout(function () { burst(k.querySelector('.king-crown-wrap'), 46, 620); sparkleSound(); party(K_MS - 1400); }, 1150);
      for (var ki = 1; ki < 6; ki++) setTimeout(function () { burst(k.querySelector('.king-crown-wrap'), 20, 520); }, 1150 + ki * 1700);
      celebrateBgm((K_MS - 2600) / 1000);
      finish(k, K_MS, function () { document.body.classList.remove('king-on'); });
      return;
    }
    if (ev.type === 'secret') {
      var nick = ev.nickname && ev.nickname !== '구매 고객' ? ev.nickname : '';
      var box = document.createElement('div');
      box.className = 'secret';
      // 2026-12-03 럭키위시 전용: 금빛 클로버 메달 + 세리프 SECRET + 초록 리본에 상품 이름
      box.innerHTML = '<span class="secret-rays" aria-hidden="true"></span><span class="secret-glow"></span>' + wingHtml('l') + wingHtml('r') + '<div class="secret-card"><span class="lw-corners" aria-hidden="true"></span><span class="secret-medal" aria-hidden="true"></span><p class="secret-kicker">Lucky Wish</p><p class="secret-word">SECRET</p>' +
        (ev.summary ? '<p class="secret-name"><span>' + esc(ev.summary) + '</span></p>' : '') +
        '<p class="secret-who">' + (nick ? '<b>' + esc(at(nick)) + '</b> 님 축하해요!' : '시크릿 등장! 축하해요!') + '</p></div>';
      // 2026-12-03 고객 요청: 시크릿 축하는 화면 가운데에
      var mid = document.querySelector('.secret-stage');
      if (!mid) { mid = document.createElement('div'); mid.className = 'secret-stage'; document.body.appendChild(mid); }
      mid.appendChild(box);
      // 2026-12-09 고객 요청 "조금 더 화려하게, 소리나 날개": 번쩍임 + 돌아가는 빛살 + 금빛 날개 + 하프 소리
      var flash = document.createElement('div'); flash.className = 'secret-flash'; document.body.appendChild(flash);
      setTimeout(function () { flash.remove(); }, 900);
      wingSound();
      // 2026-11-07 사용자 요청: 특수효과 10종 10초 + 축하음 + 축하 브금
      var PARTY_MS = 10000;
      party(PARTY_MS);
      burst(box, 40, 560);
      for (var bi = 1; bi < 7; bi++) setTimeout(function () { burst(box, 22, 480); }, bi * 1400);
      fanfare(); sparkleSound();
      secretBgm((PARTY_MS - 1300) / 1000);
      finish(box, Math.max(PARTY_MS, config.duration * 1000));
      return;
    }
    // 2026-12-09 고객 요청: 선물 요청서가 들어오면 결제 알림처럼 잠깐 띄운다 (보내는 분 → 받는 분)
    if (ev.type === 'gift') {
      var gsec = queue.length >= 2 ? Math.min(config.duration, 3.5) : config.duration;
      var g = document.createElement('div');
      g.className = 'alert is-gift';
      g.innerHTML =
        '<span class="lw-corners" aria-hidden="true"></span>' +
        '<img class="alert-logo" src="' + esc(C.logo) + '" alt="">' +
        '<div class="alert-body">' +
          '<span class="alert-kicker">선물 도착</span>' +
          '<div class="alert-title"><b>' + esc(at(ev.nickname)) + '</b> 님이 <b>' + esc(at(ev.summary)) + '</b> 님께</div>' +
          '<div class="alert-item">인형을 선물했어요</div>' +
        '</div>' +
        '<div class="alert-progress"><i style="animation-duration:' + gsec + 's"></i></div>';
      burst(g, 16, 300);
      stage.appendChild(g);
      chime(); sparkleSound();
      finish(g, gsec * 1000);
      return;
    }
    // 몰릴 때는 한 건을 짧게 보여 줘서 밀리지 않게 한다
    var seconds = queue.length >= 2 ? Math.min(config.duration, 3.5) : config.duration;
    var el = document.createElement('div');
    el.className = 'alert' + (ev.first ? ' is-first' : '');
    el.innerHTML =
      '<span class="lw-corners" aria-hidden="true"></span>' +
      '<img class="alert-logo" src="' + esc(C.logo) + '" alt="">' +
      '<div class="alert-body">' +
        '<span class="alert-kicker' + (ev.type === 'ordered' ? ' ordered' : '') + '">' + (ev.type === 'ordered' ? '주문 접수' : '결제 완료') + '</span>' +
        (ev.first ? '<span class="alert-first">첫 주문</span>' : '') +
        '<div class="alert-title">' + titleHtml(ev) + '</div>' +
        (ev.summary ? '<div class="alert-item">' + esc(ev.summary) + (ev.amount != null ? '<em>' + won(ev.amount) + '</em>' : '') + '</div>' : '') +
      '</div>' +
      '<div class="alert-progress"><i style="animation-duration:' + seconds + 's"></i></div>';
    burst(el, 8, 260);
    stage.appendChild(el);
    chime();
    finish(el, seconds * 1000);
  }

  // 상품 줄마다 <span class="ln"> (줄 사이 띄움, 2026-11-05)
  function lines(text) { return String(text).split('\n').filter(function (l) { return l.trim(); }).map(function (l) { return '<span class="ln">' + esc(l) + '</span>'; }).join(''); }
  // ===== 오른쪽 위: 결제 목록 + 채팅 로그 =====
  var seenBuyer = null, seenChat = null, chatPerson = null;
  var sample = {
    list: [
      { id: -3, nickname: '모찌러버', summary: '1. 라부부 랜덤박스 빅 인투 에너지 시리즈 ×2\n2. 크라이베이비 크라잉 어게인 블라인드 ×1', now: true, first: true, secret: 2 },
      { id: -2, nickname: '말랑콩떡', summary: '크라이베이비 피규어 ×1', time: '16:04' },
      { id: -1, nickname: '뽑기요정', summary: '스키니도그 블라인드 ×3', time: '16:06' }
    ],
    orders: 12, waiting: 2, items: 27, live: true, chatOn: true, chatFor: '모찌러버',
    chat: [
      { id: -3, author: '@모찌러버', message: '시크릿 제발 나와라~~' },
      { id: -2, author: '@모찌러버', message: '언박싱 너무 귀여워요 🩷' },
      { id: -1, author: '@모찌러버', message: '두근두근 ✨' }
    ]
  };
  function renderSide(st) {
    st = st || {};
    if (preview && !(st.list || []).length && !(st.chat || []).length) st = sample;
    var stat = document.querySelector('[data-side-stat]');
    if (stat) stat.textContent = (st.live ? '이번 방송 ' : '오늘 ') + (st.orders || 0) + '건';
    var list = document.querySelector('[data-buyer-list]');
    // 2026-12-03 고객 요청: 현재 순서는 닉네임만, 대기는 숫자로만 (다음 줄·상품 줄 없음)
    var rows = (st.list || []).filter(function (r) { return r.now; });
    var first = seenBuyer === null, seen = {};
    list.innerHTML = rows.length ? rows.map(function (r, i) {
      seen[r.id] = true;
      var fresh = !first && !seenBuyer[r.id];
      // 2026-11-28 럭키위시 전용 순서표: 현재 카드(클로버·현재·1 / N) + '다음' 줄
      // 2026-12-07 13번 시안: 지금 개봉 칩 + 첫 주문·시크릿 표시 + 닉네임, 오른쪽에 대기 수. 진행자 메모가 있으면 바로 아래 한 줄
      if (r.now) return '<li class="is-now' + (fresh ? ' fresh' : '') + '"><span class="buyer-ava" aria-hidden="true"></span><span class="buyer-main"><span class="buyer-tags"><b class="buyer-no">지금 개봉</b>' + (r.first ? '<i class="buyer-first">첫 주문</i>' : '') + (r.secret ? '<i class="buyer-secret">시크릿' + (r.secret > 1 ? ' ' + r.secret + '회' : '') + '</i>' : '') + '</span><span class="buyer-nick">' + esc(at(r.nickname)) + '</span></span>' + (st.waiting > 0 ? '<em class="buyer-count">대기 <b>' + st.waiting + '</b></em>' : '') + '</li>' + (r.summary ? '<li class="buyer-goods"><b>구매</b><span>' + lines(r.summary) + '</span></li>' : '');
      return '<li class="' + (fresh ? 'fresh' : '') + '"><span class="buyer-no">' + (i === 1 ? '다음' : i + 1) + '</span><span class="buyer-nick">' + esc(at(r.nickname)) + (r.first ? '<i class="buyer-first">첫 주문</i>' : '') + '</span><span class="buyer-item">' + lines(r.summary || '결제 완료') + '</span>' + (r.time ? '<time class="buyer-time">' + esc(r.time) + '</time>' : '') + '</li>';
    }).join('') : '<li class="side-empty is-wait"><span class="buyer-ava" aria-hidden="true"></span><span class="buyer-main"><span class="buyer-tags"><b class="buyer-no">대기</b></span><span class="buyer-nick">곧 개봉을 시작해요</span></span></li>';
    seenBuyer = seen;

    // 채팅 로그: 지금 개봉 중인 사람 것만. 사람이 바뀌면 통째로 바뀌고, 남은 사람이 없으면 비워져 칸이 사라진다.
    var chatBox = document.querySelector('[data-side-chat]');
    var chat = st.chat || [];
    var chatFor = st.chatFor || '';
    chatBox.hidden = !st.chatOn || !chatFor;
    var head = document.querySelector('[data-chat-head]');
    if (head) head.textContent = chatFor ? at(chatFor) : '채팅';
    if (chatFor !== chatPerson) { seenChat = null; chatPerson = chatFor; }
    var chatList = document.querySelector('[data-chat-list]');
    var firstChat = seenChat === null, seenNow = {};
    chatList.innerHTML = chat.length ? chat.map(function (m) {
      seenNow[m.id] = true;
      var fresh = !firstChat && !seenChat[m.id];
      return '<li class="' + (fresh ? 'fresh' : '') + '"><span class="chat-msg">' + esc(m.message) + '</span></li>';
    }).join('') : '<li class="side-empty">아직 채팅이 없어요</li>';
    seenChat = seenNow;
  }

  // ===== 채팅 추첨 (오른쪽 위 칸 → 발표 때는 아래쪽 가운데) =====
  var clockOffset = 0, drawSeen = null, drawRolling = false, drawFirst = true, drawState = null, drawDone = null;
  function fmtLeft(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60); }
  function setText(sel, text) { var el = document.querySelector(sel); if (el) el.textContent = text; }
  function replay(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  // 발표가 끝나면 7초 뒤 칸을 내린다
  function drawFinish(box, key) {
    setTimeout(function () {
      if (drawSeen !== key) return; // 그 사이 새 추첨이 시작됐으면 그대로 둔다
      drawDone = key;
      box.hidden = true;
      drawPlace(box, false);
    }, 7000);
  }
  // 모집 중엔 오른쪽 기둥 안, 발표 때는 body 바로 아래(아래쪽 가운데 고정). 기둥은 transform 이 걸려 있어 그 안에서는 fixed 가 안 먹는다
  function drawPlace(box, center) {
    box.classList.toggle('draw-center', center);
    var home = document.querySelector('.side');
    if (center && box.parentNode !== document.body) document.body.appendChild(box);
    else if (!center && home && box.parentNode !== home) home.appendChild(box);
  }
  function tickDraw() {
    var d = drawState, t = document.querySelector('[data-draw-time]');
    if (d && t && d.phase !== 'drawn') {
      var left = d.endsAt - (Date.now() + clockOffset) / 1000;
      t.textContent = left > 0 ? fmtLeft(left) : '마감!';
      t.classList.toggle('urgent', left > 0 && left <= 10);
      document.querySelector('[data-draw]').classList.toggle('closed', left <= 0);
      setText('[data-draw-phase]', left > 0 ? '참여 모집' : '마감');
    }
  }
  if (C.mode === 'side') setInterval(tickDraw, 250);
  // 룰렛 칸이 넘어갈 때 ‘틱’ 소리
  function tickClick() {
    if (!config.sound) return;
    try {
      var a = ctx(), t0 = a.currentTime, o = a.createOscillator(), g = a.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(1320, t0); // 2026-12-03 나무 '톡' 소리로 교체
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);
      o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + 0.05);
    } catch (e) { /* 소리 실패는 무시 */ }
  }
  // 룰렛: 슬롯머신처럼 이름 띠가 위로 흐르다 등감속으로 느려지고 당첨자 칸에서 살짝 튕기며 멈춘다. 5초.
  function rollTo(reel, pool, winner, done) {
    var others = pool.filter(function (n) { return n !== winner; });
    if (!others.length) others = pool.length ? pool.slice() : [winner];
    var lineH = Math.round(parseFloat(getComputedStyle(reel).fontSize) * 1.4);
    var items = [], count = 48, shift = Math.floor(Math.random() * others.length);
    for (var k = 0; k < count; k++) items.push(others[(k + shift) % others.length]);
    items.push(winner);
    var strip = document.createElement('div');
    strip.className = 'draw-strip';
    items.forEach(function (n) { var it = document.createElement('i'); it.textContent = n; strip.appendChild(it); });
    reel.textContent = '';
    reel.style.setProperty('--lh', lineH + 'px');
    reel.style.setProperty('height', lineH + 'px', 'important');
    reel.style.setProperty('line-height', lineH + 'px', 'important');
    reel.classList.add('rolling');
    reel.appendChild(strip);
    var N = items.length - 1, D = N * lineH, T = 5000;
    strip.style.transform = 'translateY(0)';
    strip.style.filter = 'blur(2.5px)';
    for (var line = 1; line <= N; line++) {
      var tk = T * (1 - Math.sqrt(1 - line / N));
      var lps = (2 * N / T) * (1 - tk / T) * 1000;
      if (lps < 14) setTimeout(tickClick, tk);
    }
    void strip.offsetHeight;
    strip.style.transition = 'transform ' + T + 'ms cubic-bezier(.25, .46, .45, .94), filter 900ms ease-out ' + Math.round(T * .25) + 'ms';
    strip.style.transform = 'translateY(' + (-D) + 'px)';
    strip.style.filter = 'blur(0)';
    setTimeout(function () {
      strip.style.transition = 'transform 150ms ease-out';
      strip.style.transform = 'translateY(' + (-(D + lineH * 0.25)) + 'px)';
      setTimeout(function () {
        strip.style.transition = 'transform 400ms cubic-bezier(.2, 1.8, .4, 1)';
        strip.style.transform = 'translateY(' + (-D) + 'px)';
      }, 160);
      setTimeout(function () {
        reel.classList.remove('rolling');
        reel.style.removeProperty('height');
        reel.style.removeProperty('line-height');
        reel.textContent = winner;
        replay(reel, 'land');
        done();
      }, 600);
    }, T);
  }
  function renderDraw(d) {
    var box = document.querySelector('[data-draw]');
    if (!box) return;
    // 2026-11-05: 참여 모집은 결제 목록 소스(오른쪽 기둥), 당첨 발표는 결제 알림 소스(화면 가운데)에서만 그린다.
    // 두 소스가 따로 움직이므로 결제 목록 소스를 옮겨도 발표 위치는 그대로다.
    // 2026-12-07 참여 모집 중인지 표시해 둔다 (결제 알림이 추첨 칸 아래로 내려가도록)
    document.body.classList.toggle('has-draw', !!(d && d.phase !== 'drawn'));
    // 2026-12-10 결제 알림 소스도 모집 칸을 보이지 않는 카드 밑에 그려 둔다 (알림을 그 아래로 내릴 높이를 재려고)
    if (d && C.mode === 'side' && d.phase === 'drawn') d = null;
    drawState = d || null;
    if (d && d.serverTime) clockOffset = d.serverTime * 1000 - Date.now();
    // 발표가 끝나 이미 내린 추첨이면 다시 띄우지 않는다
    if (d && drawDone === d.id + '|' + d.drawSeq) { box.hidden = true; return; }
    box.hidden = !d;
    if (!d) { drawSeen = null; drawFirst = false; drawDone = null; drawPlace(box, false); return; }
    drawPlace(box, d.phase === 'drawn');
    var openEl = document.querySelector('[data-draw-open]'), rollEl = document.querySelector('[data-draw-roll]');
    setText('[data-draw-prize]', d.prize);
    setText('[data-draw-prize2]', d.prize);
    setText('[data-draw-keyword]', d.keyword);
    setText('[data-draw-count]', '참여 ' + d.count + '명' + (d.members ? ' · 멤버 ' + d.members + '명' : ''));
    setText('[data-draw-count2]', '총 ' + d.count + '명 참여'); // 2026-12-19 고객 요청: 발표 때도 참여 인원
    if (d.phase !== 'drawn') {
      openEl.hidden = false; rollEl.hidden = true; drawSeen = null; drawFirst = false;
      tickDraw();
      return;
    }
    setText('[data-draw-phase]', '당첨 발표');
    var key = d.id + '|' + d.drawSeq;
    if (drawRolling || drawSeen === key) return;
    var list = document.querySelector('[data-draw-winners]'), reel = document.querySelector('[data-draw-reel]');
    openEl.hidden = true; rollEl.hidden = false;
    var sameDraw = drawSeen && drawSeen.split('|')[0] === String(d.id);
    var already = sameDraw ? list.children.length : 0;
    drawSeen = key;
    if (drawFirst) {
      // 오버레이를 추첨이 끝난 뒤에 켰으면 결과만 보여 준다
      drawFirst = false;
      list.innerHTML = d.winners.map(function (w, i) { return '<li><b>' + (i + 1) + '등</b>' + esc(w) + '</li>'; }).join('');
      reel.textContent = d.winners[d.winners.length - 1] || '';
      drawFinish(box, key);
      return;
    }
    if (!already) list.innerHTML = '';
    drawRolling = true;
    var i = already;
    (function next() {
      if (i >= d.winners.length) { drawRolling = false; drawFinish(box, key); return; }
      rollTo(reel, d.pool, d.winners[i], function () {
        var li = document.createElement('li');
        li.innerHTML = '<b>' + (i + 1) + '등</b>' + esc(d.winners[i]);
        list.appendChild(li);
        sparkleSound();
        burst(box, 34, 560);
        setTimeout(function () { burst(box, 20, 460); }, 700);
        i++;
        setTimeout(next, 1400);
      });
    })();
  }

  // ===== 조회 =====
  // ===== 특수효과 (2026-11-05 사용자 요청): 관리자에서 켠 효과를 결제 알림 소스 전체 화면에 잔잔하게 띄운다 =====
  var fxLayer = null, fxTimers = {};
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  function fxSpawn(cls, text, vars, life) {
    if (!fxLayer) { fxLayer = document.createElement('div'); fxLayer.className = 'fx-layer'; document.body.insertBefore(fxLayer, document.body.firstChild); }
    var el = document.createElement('i');
    el.className = 'fx ' + cls;
    if (text) el.textContent = text;
    Object.keys(vars).forEach(function (k) { el.style.setProperty('--' + k, vars[k]); });
    fxLayer.appendChild(el);
    setTimeout(function () { el.remove(); }, life);
    if (fxLayer.children.length > (partyTimers.length ? 320 : 160)) fxLayer.firstChild.remove();
  }
  // 2026-11-29 럭키위시 전용 특수효과 10종 (행운·소원 테마, 깅모지 것과 겹치지 않게 전부 교체)
  var FX = {
    clover: [650, function () { var d = rnd(8, 13); fxSpawn('fx-clover', '', { x: rnd(-3, 100) + '%', d: d + 's', s: rnd(.6, 1.5).toFixed(2), dx: rnd(-140, 140) + 'px', r: rnd(-540, 540) + 'deg' }, d * 1000); }],
    coins: [520, function () { var d = rnd(5, 8); fxSpawn('fx-coin', '', { x: rnd(2, 98) + '%', d: d + 's', s: rnd(.6, 1.3).toFixed(2), dx: rnd(-60, 60) + 'px', f: rnd(.5, 1.1).toFixed(2) + 's' }, d * 1000); }],
    balloons: [1300, function () { var d = rnd(10, 15); fxSpawn('fx-balloon', '', { x: rnd(3, 97) + '%', d: d + 's', s: rnd(.7, 1.4).toFixed(2), dx: rnd(-70, 70) + 'px', c: pick(['#cfe0bf', '#f3dfa6', '#f6d4cf', '#fffaf0', '#dbe6ef']) }, d * 1000); }],
    dandelion: [700, function () { var d = rnd(11, 17); fxSpawn('fx-seed', '', { x: rnd(-10, 40) + '%', y: rnd(10, 85) + '%', d: d + 's', s: rnd(.6, 1.4).toFixed(2), dx: rnd(700, 1300) + 'px', dy: rnd(-260, 60) + 'px', r: rnd(-60, 60) + 'deg' }, d * 1000); }],
    lanterns: [1500, function () { var d = rnd(13, 19); fxSpawn('fx-lantern', '', { x: rnd(4, 96) + '%', d: d + 's', s: rnd(.6, 1.3).toFixed(2), dx: rnd(-50, 50) + 'px' }, d * 1000); }],
    bokeh: [700, function () { var d = rnd(4, 7); fxSpawn('fx-bokeh', '', { x: rnd(0, 100) + '%', y: rnd(0, 100) + '%', d: d + 's', s: rnd(.6, 2.2).toFixed(2), c: pick(['rgba(248,224,154,.55)', 'rgba(207,224,191,.55)', 'rgba(255,255,255,.6)', 'rgba(246,212,207,.5)']) }, d * 1000); }],
    glitter: [90, function () { var d = rnd(2.2, 3.6); fxSpawn('fx-glitter', '', { x: rnd(-5, 105) + '%', d: d + 's', s: rnd(.5, 1.4).toFixed(2), dx: rnd(-160, -40) + 'px' }, d * 1000); }],
    sunbeam: [6000, function () { var d = 9; fxSpawn('fx-sunbeam', '', { x: pick(['-8%', '72%']), d: d + 's', r: rnd(-12, 12) + 'deg' }, d * 1000); }],
    ribbons: [480, function () { var d = rnd(6, 10); fxSpawn('fx-ribbon', '', { x: rnd(-3, 103) + '%', d: d + 's', s: rnd(.7, 1.3).toFixed(2), dx: rnd(-120, 120) + 'px', r: rnd(-720, 720) + 'deg', c: pick(['#e3b250', '#a9bf96', '#f2c6bd', '#fffaf0', '#c48d2b']) }, d * 1000); }],
    lucky: [1600, function () { var d = rnd(8, 12); fxSpawn('fx-word', pick(['LUCKY', 'WISH', '행운', '럭키', 'LUCKY WISH', '소원 성취']), { x: rnd(6, 88) + '%', d: d + 's', s: rnd(.7, 1.3).toFixed(2), dx: rnd(-60, 60) + 'px', r: rnd(-8, 8) + 'deg' }, d * 1000); }]
  };
  function applyFx(list) {
    Object.keys(FX).forEach(function (k) {
      var want = list.indexOf(k) >= 0;
      if (want && !fxTimers[k]) { FX[k][1](); fxTimers[k] = setInterval(FX[k][1], FX[k][0]); }
      if (!want && fxTimers[k]) { clearInterval(fxTimers[k]); delete fxTimers[k]; }
    });
    document.body.classList.toggle('has-fx', list.length > 0);
  }

  // 2026-11-29 방송 사진 띄우기: 관리자가 누른 사진을 가운데에 띄우고, 내리면 사라진다
  var photoKey = '';
  function renderPhoto(ph) {
    var box = document.querySelector('.obs-photo');
    var key = ph ? ph.id + '@' + ph.at : '';
    if (key === photoKey) return;
    photoKey = key;
    if (!box) { box = document.createElement('figure'); box.className = 'obs-photo'; box.innerHTML = '<img alt=""><figcaption></figcaption>'; document.body.appendChild(box); }
    if (!ph) { box.classList.remove('on'); return; }
    var img = box.querySelector('img');
    var show = function () { box.querySelector('figcaption').textContent = ph.title || ''; box.querySelector('figcaption').hidden = !ph.title; box.classList.add('on'); };
    box.classList.remove('on');
    img.onload = show; img.onerror = function () { box.classList.remove('on'); };
    img.src = ph.src;
    if (img.complete && img.naturalWidth) show();
  }

  // 2026-12-03 상품 전광판: 관리자가 켠 상품(사진·이름·가격)을 옆에 띄우고, 여러 개면 정한 초마다 넘긴다
  var sign = { key: '', items: [], idx: 0, timer: null, box: null, clock: null };
  function signBox() {
    if (sign.box) return sign.box;
    var b = document.createElement('section');
    b.className = 'obs-sign';
    b.innerHTML = '<span class="lw-corners" aria-hidden="true"></span><div class="sign-label"></div><div class="sign-card"><div class="sign-face"><div class="sign-img"><img alt=""></div><div class="sign-name"></div><div class="sign-price"></div></div></div><div class="sign-foot"><span class="sign-dots"></span><span class="sign-clock"></span></div>';
    document.body.appendChild(b);
    sign.box = b;
    return b;
  }
  function signFill(it) {
    var b = signBox();
    var img = b.querySelector('.sign-img img');
    if (it.src) { img.hidden = false; if (img.getAttribute('src') !== it.src) img.src = it.src; } else { img.hidden = true; img.removeAttribute('src'); }
    b.querySelector('.sign-name').textContent = it.title || '';
    b.querySelector('.sign-price').textContent = it.price || '';
    var dots = b.querySelector('.sign-dots');
    dots.innerHTML = sign.items.length > 1 ? sign.items.map(function (_, i) { return '<i class="' + (i === sign.idx ? 'on' : '') + '"></i>'; }).join('') : '';
  }
  function signNext() {
    if (sign.items.length < 2) return;
    var nextIdx = (sign.idx + 1) % sign.items.length;
    var it = sign.items[nextIdx];
    var face = signBox().querySelector('.sign-face');
    var go = function () {
      face.classList.remove('flip-in'); face.classList.add('flip-out');
      setTimeout(function () { sign.idx = nextIdx; signFill(it); face.classList.remove('flip-out'); void face.offsetWidth; face.classList.add('flip-in'); }, 320);
    };
    // 사진을 먼저 받아 두고 넘긴다(넘긴 뒤 빈 칸이 보이지 않게)
    if (it.src) { var pre = new Image(); pre.onload = pre.onerror = go; pre.src = it.src; } else go();
  }
  function signTick() {
    if (!sign.clock) return;
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    sign.clock.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  setInterval(signTick, 1000);
  function renderSign(sg) {
    var key = sg ? JSON.stringify(sg) : '';
    if (key === sign.key) return;
    sign.key = key;
    clearInterval(sign.timer); sign.timer = null;
    if (!sg || !sg.items || !sg.items.length) { if (sign.box) sign.box.classList.remove('on'); sign.items = []; return; }
    var b = signBox();
    var curId = sign.items[sign.idx] && sign.items[sign.idx].id;
    sign.items = sg.items;
    sign.idx = Math.max(0, sg.items.findIndex(function (x) { return x.id === curId; }));
    b.classList.toggle('is-right', sg.side === 'right');
    b.style.setProperty('--sign-top', sg.top + '%');
    var lab = b.querySelector('.sign-label');
    lab.textContent = sg.label || ''; lab.hidden = !sg.label;
    sign.clock = b.querySelector('.sign-clock');
    sign.clock.hidden = !sg.clock;
    if (!sg.clock) sign.clock = null; else signTick();
    signFill(sign.items[sign.idx]);
    b.classList.add('on');
    if (sign.items.length > 1) sign.timer = setInterval(signNext, Math.max(3, sg.sec || 6) * 1000);
  }

  // 결제 알림 소스: 보이지 않는 순서표 카드를 똑같이 그려 아랫변 위치를 재고, 알림을 그 밑에 붙인다
  function measureCard(side) {
    var ghost = document.querySelector('.side-ghost');
    if (!ghost) return;
    try { renderSide(side); } catch (e) { return; }
    var b = Math.round(ghost.getBoundingClientRect().bottom);
    var dr = ghost.querySelector('[data-draw]');
    if (dr && !dr.hidden) b = Math.max(b, Math.round(dr.getBoundingClientRect().bottom));
    if (b > 0) document.documentElement.style.setProperty('--card-bottom', b + 'px');
  }

  // 2026-12-09 방송 글 배너: 관리자에서 등록한 글을 왼쪽 위(예전 주문 주소 자리)에 띄운다
  function renderBanner(t) {
    var el = document.querySelector('[data-banner]');
    if (!el) return;
    t = String(t || '');
    if (el.getAttribute('data-text') === t) return;
    el.setAttribute('data-text', t);
    el.hidden = !t;
    document.body.classList.toggle('has-banner', !!t);
    if (!t) { el.innerHTML = ''; return; }
    // 2026-12-09 고객 요청: 전광판처럼 글자가 계속 지나가게. 한 줄로 이어 붙여 왼쪽으로 끝없이 흐른다
    var one = '<span>' + esc(t.split(String.fromCharCode(13)).join('').split(String.fromCharCode(10)).join('   ·   ')) + '</span>';
    el.innerHTML = '<div class="obs-banner-track">' + one + '</div>';
    var track = el.firstChild, w = track.firstChild.offsetWidth || 1;
    var n = Math.ceil(el.clientWidth / w) + 1, half = '';
    for (var i = 0; i < n; i++) half += one;
    track.innerHTML = half + half;
    track.style.animationDuration = Math.max(4, (w * n) / 90) + 's';
  }

  function poll() {
    var url = '/obs/feed?key=' + encodeURIComponent(C.key) + '&after=' + after + (C.mode === 'side' ? '&side=1' : '&draw=1') + (C.mute ? '&mute=1' : '');
    fetch(url, { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.message || 'feed');
      failCount = 0;
      config = j.config || config;
      if (C.mute) config.sound = false;
      if (C.mode === 'alert') { applyFx(config.fx || []); renderDraw(j.draw); renderPhoto(j.photo); renderSign(j.sign); renderBanner(j.banner); measureCard(j.side); }
      if (C.mode === 'side') { renderSide(j.side); renderDraw(j.draw); }
      else {
        if (after >= 0 || C.mute) (j.events || []).forEach(function (ev) { if (ev.type === 'gacha' && ev.slot) gbPending[ev.slot] = 1; queue.push(ev); });
        renderBoard(j.gboard);
        showNext();
      }
      after = j.last;
      // 새 버전이 배포되면 화면에 알림·뽑기·추첨이 없는 순간에 스스로 새로고침한다 (OBS 에서 직접 새로고침할 필요 없음)
      if (j.build) {
        if (!build) build = j.build;
        else if (j.build !== build && !showing && !queue.length && !j.draw && !preview) { location.reload(); return; }
      }
    }).catch(function () {
      failCount++;
    }).then(function () {
      // 서버가 응답하지 않으면 조회 간격을 늘렸다가 복구되면 원래대로
      setTimeout(poll, failCount ? Math.min(15000, C.poll * (1 + failCount)) : C.poll);
    });
  }

  if (preview) {
    var bar = document.createElement('div');
    bar.className = 'preview-bar';
    bar.innerHTML = '<span>미리보기 화면입니다. 체크무늬는 OBS에서 투명하게 보입니다.</span>';
    if (C.mode === 'alert') {
      var add = function (label, ev) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = label;
        b.addEventListener('click', function () { queue.push(ev); showNext(); });
        bar.insertBefore(b, bar.lastChild);
      };
      add('결제 알림 보기', { type: 'paid', nickname: '모찌러버', title: '모찌러버님 결제 완료!', summary: '라부부 랜덤박스 ×2', amount: null });
      add('첫 주문 알림 보기', { type: 'paid', first: true, nickname: '모찌러버', title: '모찌러버님 결제 완료!', summary: '라부부 랜덤박스 ×2', amount: null });
      add('선물 알림 보기', { type: 'gift', nickname: '모찌러버', summary: '럭키언니' });
      add('시크릿 축하 보기', { type: 'secret', nickname: '모찌러버', summary: '라부부 시크릿' });
      add('시크왕 수여 보기', { type: 'king', nickname: '하늘별', summary: '12월 시크왕', count: 5 });
      add('타로카드 3장 보기', { type: 'tarot', nickname: '모찌러버', board: { size: 30, total: 500, opened: [{ slot: 213, win: false }, { slot: 218, win: true, name: '뽕사장 젤리' }, { slot: 224, win: false }, { slot: 231, win: false }, { slot: 237, win: false }, { slot: 40, win: false }] }, cards: [{ name: '아메리카노 1잔 기프티콘', win: true, slot: 217 }, { name: '', win: false, slot: 229 }, { name: '뽕사장 젤리', win: true, slot: 212 }] });
      add('타로카드 15장 보기', { type: 'tarot', nickname: '큰손언니', board: { size: 30, total: 120, opened: [] }, cards: Array.apply(null, Array(15)).map(function (_, i) { return i === 4 ? { name: '아메리카노 1잔 기프티콘', win: true } : i === 11 ? { name: '무료배송 쿠폰', win: true } : { name: '', win: false }; }) });
      add('타로카드 10장 보기', { type: 'tarot', nickname: '럭키언니', board: { size: 30, opened: [] }, cards: [0,1,2,3,4,5,6,7,8,9].map(function (i) { return i === 2 ? { name: '무료배송 쿠폰', win: true } : i === 6 ? { name: '뽕사장 젤리', win: true } : { name: '', win: false }; }) });
    }
    document.body.appendChild(bar);
  }
  // OBS 소스 크기 점검 (2026-11-05): 브라우저 소스를 기본값 800×600 으로 넣으면 배치가 틀어진다.
  // OBS 안에서만(window.obsstudio) 세로 1080×1920·가로 1920×1080 비율이 아니면 경고를 띄운다.
  function checkSize() {
    if (!window.obsstudio) return;
    var w = window.innerWidth, h = window.innerHeight, r = w / h;
    var ok = (r > 0.52 && r < 0.6) || (r > 1.7 && r < 1.85);
    var box = document.getElementById('obs-size-warn');
    if (ok) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'obs-size-warn';
      box.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:99;padding:14px 16px;border-radius:16px;background:#b3263e;color:#fff;font:800 18px/1.45 Pretendard,"Malgun Gothic",sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.4)';
      document.body.appendChild(box);
    }
    box.textContent = 'OBS 소스 크기가 ' + w + '×' + h + ' 입니다. 소스 속성에서 너비 1080, 높이 1920 으로 바꾸고, 오른쪽 클릭 → 변환 → 변환 초기화(Ctrl+R)를 눌러 주세요.';
  }
  checkSize();
  window.addEventListener('resize', checkSize);
  poll();
  window.OBS_OK = 1; // 스크립트가 끝까지 돌았다는 표시 (없으면 페이지가 스스로 새로고침)
  try { sessionStorage.removeItem('obsRetry'); } catch (e) {}
})();
