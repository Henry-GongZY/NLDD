/* global io */
const socket = io();

// --------------- DOM refs ---------------
const joinSection   = document.getElementById('join-section');
const lobbySection  = document.getElementById('lobby-section');
const gameSection   = document.getElementById('game-section');
const postSection   = document.getElementById('post-section');
const endSection    = document.getElementById('end-section');

const roomMeta      = document.getElementById('room-meta');

const roomIdInput   = document.getElementById('roomIdInput');
const nameInput     = document.getElementById('nameInput');
const joinBtn       = document.getElementById('joinBtn');
const errJoin       = document.getElementById('errJoin');

const playersList   = document.getElementById('playersList');
const durationSelect= document.getElementById('durationSelect');
const startBtn      = document.getElementById('startBtn');

const timeline      = document.getElementById('timeline');
const statusText    = document.getElementById('statusText');
const countdown     = document.getElementById('countdown');
const hourInfo      = document.getElementById('hourInfo');
const awakeBox      = document.getElementById('awakeBox');
const awakeList     = document.getElementById('awakeList');
const cheeseBox     = document.getElementById('cheeseBox');
const cheeseState   = document.getElementById('cheeseState');

const yourWake      = document.getElementById('yourWake');
const roleText      = document.getElementById('roleText');

const peekArea      = document.getElementById('peekArea');
const peekTargetSel = document.getElementById('peekTarget');
const peekBtn       = document.getElementById('peekBtn');
const peekResult    = document.getElementById('peekResult');

const eventsLog     = document.getElementById('eventsLog');

const postContent   = document.getElementById('postContent');
const endSummary    = document.getElementById('endSummary');

// --------------- Local state ---------------
let MY = {
  roomId: null,
  meId: null,
  isHost: false,
  role: null,         // 'thief' | 'innocent'
  wakeHour: null,
  room: null
};

let tickTimer = null;

// --------------- Helpers ---------------
function show(section) {
  [joinSection, lobbySection, gameSection, postSection, endSection]
    .forEach(s => s.classList.add('hidden'));
  section.classList.remove('hidden');
}

function setRoomMeta(text) {
  roomMeta.textContent = text || '';
}

function renderPlayers(room) {
  playersList.innerHTML = '';
  room.players.forEach(p => {
    const li = document.createElement('li');
    li.innerHTML = `
      <div>
        <strong>${p.name}</strong>
        ${p.isHost ? ' <span class="badge accent">主持人</span>' : ''}
        ${p.isYou ? ' <span class="badge">你</span>' : ''}
      </div>
      <span class="badge ${p.connected ? 'success' : ''}">${p.connected ? '在线' : '离线'}</span>
    `;
    playersList.appendChild(li);
  });

  // 主持人 UI
  startBtn.disabled = !MY.isHost || room.status !== 'lobby';
  durationSelect.disabled = !MY.isHost || room.status !== 'lobby';

  // 更新时长选择显示
  const sec = Math.floor(room.roundDurationMs / 1000);
  [...durationSelect.options].forEach(o => {
    if (Number(o.value) === sec) o.selected = true;
  });
}

function initTimeline() {
  timeline.innerHTML = '';
  for (let h = 1; h <= 6; h += 1) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.dataset.hour = h;
    slot.innerHTML = `<div>${h} 点</div><div class="bar"></div>`;
    timeline.appendChild(slot);
  }
}

function setActiveHour(hour, endsAt) {
  [...timeline.querySelectorAll('.slot')].forEach(el => {
    el.classList.toggle('active', Number(el.dataset.hour) === hour);
    // 重置进度条
    const bar = el.querySelector('.bar');
    if (bar) bar.style.width = '0';
  });

  if (tickTimer) clearInterval(tickTimer);
  if (!endsAt) {
    countdown.textContent = '';
    return;
  }

  const total = endsAt - Date.now(); // 仅用于初始化，实际每秒刷新
  const activeSlot = timeline.querySelector(`.slot[data-hour="${hour}"]`);
  const bar = activeSlot?.querySelector('.bar');

  tickTimer = setInterval(() => {
    const remain = Math.max(0, endsAt - Date.now());
    countdown.textContent = `剩余 ${Math.ceil(remain/1000)} 秒`;
    if (bar) {
      const dur = MY.room?.roundDurationMs || 60_000;
      const pct = 100 * (1 - remain / dur);
      bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    }
    if (remain <= 0) {
      clearInterval(tickTimer);
    }
  }, 200);
}

function logEvent(text) {
  const p = document.createElement('div');
  p.textContent = text;
  eventsLog.prepend(p);
}

function setCheeseBadge(has) {
  cheeseState.className = 'badge ' + (has ? 'success' : 'danger');
  cheeseState.textContent = has ? '有' : '无';
}

// --------------- UI Actions ---------------
joinBtn.addEventListener('click', () => {
  const roomId = (roomIdInput.value || '').trim();
  const name = (nameInput.value || '').trim();
  if (!roomId || !name) {
    errJoin.textContent = '房间号与昵称不能为空';
    return;
  }
  errJoin.textContent = '';
  socket.emit('room:join', { roomId, name });
});

durationSelect.addEventListener('change', () => {
  if (!MY.isHost) return;
  socket.emit('room:set-duration', {
    roomId: MY.roomId,
    seconds: Number(durationSelect.value)
  });
});

startBtn.addEventListener('click', () => {
  socket.emit('room:start', { roomId: MY.roomId });
});

// 单人醒来 → 查看点数
peekBtn.addEventListener('click', () => {
  const targetId = peekTargetSel.value;
  if (!targetId) return;
  socket.emit('hour:peek', { roomId: MY.roomId, targetPlayerId: targetId });
});

// --------------- Socket handlers ---------------
// 初次加入反馈
socket.on('room:joined', (room) => {
  MY.roomId = room.id;
  MY.room = room;

  // 找到自己
  const me = room.players.find(p => p.isYou);
  MY.meId = me?.id;
  MY.isHost = me?.isHost || false;

  setRoomMeta(`房间：${room.id}`);
  renderPlayers(room);
  show(lobbySection);
  initTimeline();
});

socket.on('room:update', (room) => {
  MY.room = room;
  const me = room.players.find(p => p.isYou);
  MY.isHost = me?.isHost || false;

  renderPlayers(room);

  // 切换阶段 UI
  if (room.status === 'running') {
    show(gameSection);
    statusText.textContent = `第 ${room.currentHour} 小时进行中`;
    setActiveHour(room.currentHour, room.hourEndsAt);
  } else if (room.status === 'post') {
    show(postSection);
    postContent.textContent = '等待大盗指定共犯…';
  } else if (room.status === 'ended') {
    show(endSection);
  } else {
    show(lobbySection);
  }
});

socket.on('error:msg', (msg) => {
  // 在顶部/弹窗也可展示
  if (joinSection.classList.contains('hidden')) {
    logEvent(`❗ ${msg}`);
  } else {
    errJoin.textContent = msg;
  }
});

// 私有信息：你的点数（醒来时间）
socket.on('private:your-wake', ({ wakeHour }) => {
  MY.wakeHour = wakeHour;
  yourWake.textContent = `${wakeHour} 点`;
});
socket.on('private:your-role', ({ role }) => {
  MY.role = role;
  roleText.textContent = role === 'thief' ? '大盗' : '普通人';
});

// 公共 tick（小时开始）
// socket.on('hour:public-tick', ({ hour, endsAt }) => {
//   show(gameSection);
//   statusText.textContent = `第 ${hour} 小时进行中`;
//   hourInfo.textContent = `${hour} 点`;
//   setActiveHour(hour, endsAt);

//   // 清空“当小时”区域
//   awakeList.innerHTML = '';
//   cheeseState.textContent = '—';
//   cheeseState.className = 'badge';
//   peekArea.classList.add('hidden');
//   peekResult.textContent = '';
// });

socket.on('hour:public-tick', ({ hour, endsAt }) => {
  show(gameSection);
  statusText.textContent = `第 ${hour} 小时进行中`;
  hourInfo.textContent = `${hour} 点`;
  setActiveHour(hour, endsAt);

  // 只有当“这一小时我并不会醒来”时，才清理私有区；
  // 否则等待 hour:start 来填充（避免被覆盖）。
  if (MY.wakeHour !== hour) {
    awakeList.innerHTML = '';
    cheeseState.textContent = '—';
    cheeseState.className = 'badge';
    peekArea.classList.add('hidden');
    peekResult.textContent = '';
  }
});

// 当小时开始（仅醒着的人收到）
socket.on('hour:start', ({ hour, endsAt, awakePlayers, onlyOneAwake, cheesePresentAtStart }) => {
  if (MY.wakeHour !== hour) return; // 不是你的小时则忽略

  // 同醒名单
  awakeList.innerHTML = '';
  awakePlayers.forEach(p => {
    const li = document.createElement('li');
    li.textContent = p.name;
    awakeList.appendChild(li);
  });

  // 奶酪状态（开始时）
  setCheeseBadge(cheesePresentAtStart);

  // 单人醒来 → 可查看点数
  if (onlyOneAwake) {
    peekArea.classList.remove('hidden');
    // 目标列表（除自己）
    peekTargetSel.innerHTML = '';
    MY.room.players.forEach(p => {
      if (!p.isYou) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        peekTargetSel.appendChild(opt);
      }
    });
  } else {
    peekArea.classList.add('hidden');
  }

  logEvent(`你在 ${hour} 点醒来。${onlyOneAwake ? '（只有你一人）' : ''}`);
});

// 偷窃事件（仅当小时醒着的人收到）
socket.on('hour:cheese-stolen', ({ hour, thief }) => {
  if (MY.wakeHour !== hour) return;
  setCheeseBadge(false);
  if (thief) {
    logEvent(`🧀 ${thief.name} 偷走了奶酪！`);
  } else {
    logEvent('🧀 奶酪不见了！');
  }
});

// 查看点数结果（私有）
socket.on('hour:peek-result', ({ target, wakeHour }) => {
  peekResult.textContent = `你查看了 ${target.name} 的点数：${wakeHour} 点`;
  logEvent(`你查看了 ${target.name} 的点数：${wakeHour} 点`);
});

// 小时结束（仅当小时醒着的人）
socket.on('hour:end', ({ hour }) => {
  if (MY.wakeHour !== hour) return;
  logEvent(`${hour} 点结束，你再次沉睡…`);
});

// 收官：只有大盗会收到“选择共犯”
socket.on('post:choose-accomplice', ({ candidates }) => {
  show(postSection);
  if (MY.role !== 'thief') {
    postContent.textContent = '等待大盗指定共犯…';
    return;
  }
  const wrap = document.createElement('div');
  const select = document.createElement('select');
  candidates.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    select.appendChild(opt);
  });
  const btn = document.createElement('button');
  btn.className = 'primary';
  btn.textContent = '指定为共犯';
  btn.addEventListener('click', () => {
    socket.emit('post:choose', { roomId: MY.roomId, targetPlayerId: select.value });
    postContent.textContent = '已提交，等待结算…';
  });

  wrap.innerHTML = '<div class="sub">悄悄选择一名共犯（仅你与对方互知）</div>';
  wrap.appendChild(select);
  wrap.appendChild(btn);
  postContent.innerHTML = '';
  postContent.appendChild(wrap);
});

// 私信：大盗与共犯互知
socket.on('post:pair', ({ youAre, partnerName }) => {
  show(postSection);
  const roleLabel = youAre === 'thief' ? '你是大盗' : '你是共犯';
  postContent.innerHTML = `
    <div class="info-box">
      <div>${roleLabel}</div>
      <div>你的搭档是：<strong>${partnerName}</strong></div>
    </div>
    <div class="muted">其他人不会收到任何身份信息。</div>
  `;
});

// 结算
socket.on('game:ended', ({ summary }) => {
  show(endSection);
  endSummary.innerHTML = `
    <div>你的名字：<strong>${summary.yourName}</strong></div>
    <div>你的点数（醒来时间）：<strong>${summary.yourWakeHour} 点</strong></div>
    <div>你的身份：<strong>${summary.role === 'thief' ? '大盗' : '普通人'}</strong></div>
    ${summary.isAccomplice ? `<div>你是 <strong>共犯</strong>，你的搭档是 <strong>${summary.accompliceKnowsYou}</strong></div>` : ''}
    ${summary.thiefPartner ? `<div>你是大盗，你指定的共犯是 <strong>${summary.thiefPartner}</strong></div>` : ''}
    <div class="muted" style="margin-top:8px">提示：结算不对全体公开他人点数/身份，仅展示你有权知道的信息。</div>
  `;
});

// -------------------- URL 参数自动填充 --------------------
(function autoFillFromURL(){
  const params = new URLSearchParams(location.search);
  const rid = params.get('room');
  if (rid) {
    roomIdInput.value = rid;
  }
})();
