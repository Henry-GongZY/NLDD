/* eslint-disable no-console */
const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

// --------------------- 基础服务 ---------------------
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;

// --------------------- 游戏状态结构 ---------------------
// rooms: Map<roomId, RoomState>
const rooms = new Map();

/**
 * RoomState:
 * {
 *   id: string,
 *   hostId: string | null,
 *   status: 'lobby' | 'running' | 'post' | 'ended',
 *   roundDurationMs: number,  // 每小时时长 (15s ~ 120s*1000)
 *   players: Map<socketId, Player>,
 *   currentHour: number,      // 0(未开始) or 1..6
 *   cheesePresent: boolean,   // 全局奶酪状态
 *   thiefId: string | null,
 *   accompliceId: string | null,
 *   hourEndsAt: number | null, // 时间戳
 *   _stealScheduled: boolean,  // 内部标记
 * }
 *
 * Player:
 * {
 *   id: string,
 *   name: string,
 *   connected: boolean,
 *   isHost: boolean,
 *   role: 'thief' | 'innocent',   // 共犯不改变基础角色，仅在 post 阶段互知
 *   wakeHour: number | null,      // 1..6
 * }
 */

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      hostId: null,
      status: 'lobby',
      roundDurationMs: 60_000, // 默认 60s
      players: new Map(),
      currentHour: 0,
      cheesePresent: true,
      thiefId: null,
      accompliceId: null,
      hourEndsAt: null,
      _stealScheduled: false
    });
  }
  return rooms.get(roomId);
}

function sanitizeRoomForClient(room, forSocketId = null) {
  // 公开信息：不暴露任何私密（如他人点数、角色）
  const players = [...room.players.values()].map(p => ({
    id: p.id,
    name: p.name,
    connected: p.connected,
    isHost: p.isHost,
    isYou: p.id === forSocketId
  }));
  return {
    id: room.id,
    status: room.status,
    roundDurationMs: room.roundDurationMs,
    players,
    currentHour: room.currentHour,
    // 不向全体公开奶酪状态与偷窃者身份；这些在当小时只发给醒着的人
    // 不公开 wakeHour/role
    hourEndsAt: room.hourEndsAt
  };
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt1to6() {
  return Math.floor(Math.random() * 6) + 1;
}

function getPlayersArray(room) {
  return [...room.players.values()];
}

function getAwakePlayers(room, hour) {
  return getPlayersArray(room).filter(p => p.wakeHour === hour);
}

function isHost(socket, room) {
  return room.hostId === socket.id && room.players.get(socket.id)?.isHost;
}

function broadcastRoom(room) {
  for (const [sid] of room.players) {
    const sock = io.sockets.sockets.get(sid);
    if (sock) {
      sock.emit('room:update', sanitizeRoomForClient(room, sid));
    }
  }
}

function leaveCleanup(socket) {
  // 如果 socket 掉线，标记玩家 connected=false；房间无人则删除。
  for (const room of rooms.values()) {
    if (room.players.has(socket.id)) {
      const p = room.players.get(socket.id);
      p.connected = false;

      // 如果 host 离线，顺位给下一个在线玩家
      if (room.hostId === socket.id) {
        const candidates = getPlayersArray(room).filter(pp => pp.connected);
        if (candidates.length > 0) {
          room.hostId = candidates[0].id;
          candidates[0].isHost = true;
        } else {
          room.hostId = null;
        }
      }

      broadcastRoom(room);
    }
  }
}

function ensureMinPlayers(room) {
  // 推荐 3+；正式运行时可按需调整，这里强制至少 3 人
  const alive = getPlayersArray(room);
  const count = alive.length;
  return count >= 3;
}

function assignRolesAndWake(room) {
  const players = getPlayersArray(room);
  const thief = pickRandom(players);
  room.thiefId = thief.id;
  players.forEach(p => {
    p.role = (p.id === thief.id) ? 'thief' : 'innocent';
    p.wakeHour = randomInt1to6();
  });
}

function nowMs() { return Date.now(); }

// 在指定 room 当前小时触发偷窃（仅当是大盗小时 & 奶酪仍在）
function scheduleStealIfThiefHour(room, hour) {
  if (!room.thiefId) return;
  const thief = room.players.get(room.thiefId);
  if (!thief) return;
  if (thief.wakeHour !== hour) return; // 不是大盗的小时

  // 在该小时中段自动偷窃（例如 40% 处）
  const delay = Math.floor(room.roundDurationMs * 0.4);
  room._stealScheduled = true;

  setTimeout(() => {
    if (room.status !== 'running') return;
    if (!room.cheesePresent) return; // 已被偷（理论上不会发生）
    // 只向当小时醒着玩家广播偷窃事件
    const awake = getAwakePlayers(room, hour);
    room.cheesePresent = false;
    const reveal = awake.length > 1; // 多人醒来时公开是谁

    awake.forEach(p => {
      const sock = io.sockets.sockets.get(p.id);
      if (sock) {
        sock.emit('hour:cheese-stolen', {
          hour,
        //   thief: { id: thief.id, name: thief.name }
          thief: reveal ? { id: thief.id, name: thief.name } : null
        });
      }
    });
  }, delay);
}

async function runGame(room) {
  room.status = 'running';
  room.currentHour = 0;
  room.cheesePresent = true;
  room.accompliceId = null;
  room._stealScheduled = false;
  broadcastRoom(room);

  // 依次按 1..6 小时推进；即使无人醒来也等待完整时长。
  for (let hour = 1; hour <= 6; hour += 1) {
    room.currentHour = hour;
    room.hourEndsAt = nowMs() + room.roundDurationMs;
    room._stealScheduled = false;

    const awake = getAwakePlayers(room, hour);
    const onlyOneAwake = awake.length === 1;

    // 当小时玩家可见的信息（仅对当小时醒着的人发送）
    // awake.forEach(p => {
    //   const sock = io.sockets.sockets.get(p.id);
    //   if (sock) {
    //     sock.emit('hour:start', {
    //       hour,
    //       endsAt: room.hourEndsAt,
    //       awakePlayers: awake.map(a => ({ id: a.id, name: a.name })),
    //       onlyOneAwake,
    //       cheesePresentAtStart: room.cheesePresent
    //     });
    //   }
    // });

    // // 安排大盗偷窃（仅在大盗小时；触发时仅对 awake 广播）
    // scheduleStealIfThiefHour(room, hour);

    // // 对所有玩家广播公共“小时开始”（无私密信息）
    // io.to([...room.players.keys()]).emit('hour:public-tick', {
    //   hour,
    //   endsAt: room.hourEndsAt
    // });
    // broadcastRoom(room);

    // 先对所有玩家广播公共“小时开始”（无私密信息）
    io.to(room.id).emit('hour:public-tick', {
      hour,
      endsAt: room.hourEndsAt
    });
    broadcastRoom(room);

    // 再向当小时醒着的人发送专属信息（避免被上面的公共事件覆盖 UI）
    awake.forEach(p => {
      const sock = io.sockets.sockets.get(p.id);
      if (sock) {
        sock.emit('hour:start', {
          hour,
          endsAt: room.hourEndsAt,
          awakePlayers: awake.map(a => ({ id: a.id, name: a.name })),
          onlyOneAwake,
          cheesePresentAtStart: room.cheesePresent
        });
      }
    });

    // 安排大盗偷窃（仅在大盗小时；触发时仅对 awake 广播）
    scheduleStealIfThiefHour(room, hour);

    // 等待本小时结束
    await new Promise(res => setTimeout(res, room.roundDurationMs));

    // 通知本小时结束（仅当小时醒着的人）
    awake.forEach(p => {
      const sock = io.sockets.sockets.get(p.id);
      if (sock) sock.emit('hour:end', { hour });
    });
  }

  // 进入收官阶段：大盗指定共犯
  room.status = 'post';
  room.currentHour = 6;
  room.hourEndsAt = null;
  broadcastRoom(room);

  const thief = room.players.get(room.thiefId);
  if (thief && thief.connected) {
    const s = io.sockets.sockets.get(thief.id);
    if (s) {
      const candidates = getPlayersArray(room)
        .filter(p => p.id !== thief.id)
        .map(p => ({ id: p.id, name: p.name }));
      s.emit('post:choose-accomplice', { candidates });
    }
  } else {
    // 大盗不在线，直接结束
    endGame(room);
  }
}

function endGame(room) {
  room.status = 'ended';
  // 个人化结算：仅展示玩家有权知道的信息
  for (const p of room.players.values()) {
    const sock = io.sockets.sockets.get(p.id);
    if (!sock) continue;

    const youAreThief = p.id === room.thiefId;
    const youAreAccomplice = p.id === room.accompliceId;

    const yourSummary = {
      yourName: p.name,
      yourWakeHour: p.wakeHour,
      role: youAreThief ? 'thief' : 'innocent',
      isAccomplice: youAreAccomplice,
      // 是否告诉他人身份？只在“你是大盗/共犯时”彼此互知
      thiefPartner:
        youAreThief && room.accompliceId
          ? room.players.get(room.accompliceId)?.name
          : null,
      accompliceKnowsYou:
        youAreAccomplice ? room.players.get(room.thiefId)?.name : null
    };

    sock.emit('game:ended', { summary: yourSummary });
  }
  broadcastRoom(room);
}

// --------------------- Socket 事件 ---------------------
io.on('connection', (socket) => {
  // 加入房间
  socket.on('room:join', ({ roomId, name }) => {
    if (!roomId || !name || typeof roomId !== 'string' || typeof name !== 'string') {
      socket.emit('error:msg', '房间号与昵称不能为空');
      return;
    }
    const room = getOrCreateRoom(roomId);

    if (room.status !== 'lobby') {
      socket.emit('error:msg', '该房间游戏已开始，无法加入');
      return;
    }

    socket.join(roomId);
    const isFirst = room.players.size === 0;
    const player = {
      id: socket.id,
      name: name.trim().slice(0, 20) || '玩家',
      connected: true,
      isHost: isFirst,
      role: 'innocent',
      wakeHour: null
    };

    room.players.set(socket.id, player);
    if (isFirst) {
      room.hostId = socket.id;
    }

    // 通知本人、广播房间
    socket.emit('room:joined', sanitizeRoomForClient(room, socket.id));
    broadcastRoom(room);
  });

  // 主持人设置每小时时长
  socket.on('room:set-duration', ({ roomId, seconds }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!isHost(socket, room)) return;
    if (room.status !== 'lobby') return;

    const s = Math.max(15, Math.min(120, Number(seconds || 60)));
    room.roundDurationMs = s * 1000;
    broadcastRoom(room);
  });

  // 主持人开始游戏
  socket.on('room:start', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!isHost(socket, room)) {
      socket.emit('error:msg', '只有主持人可以开始游戏');
      return;
    }
    if (room.status !== 'lobby') return;
    if (!ensureMinPlayers(room)) {
      socket.emit('error:msg', '至少需要 3 名玩家才可开始');
      return;
    }
    assignRolesAndWake(room);

    // 将每位玩家的“自己的点数”发给本人（私有）
    for (const p of room.players.values()) {
      const s = io.sockets.sockets.get(p.id);
      if (s) {
        s.emit('private:your-wake', { wakeHour: p.wakeHour });
        if (p.id === room.thiefId) {
          s.emit('private:your-role', { role: 'thief' });
        } else {
          s.emit('private:your-role', { role: 'innocent' });
        }
      }
    }

    runGame(room);
    broadcastRoom(room);
  });

  // 单人醒来 → 查看某人点数
  socket.on('hour:peek', ({ roomId, targetPlayerId }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'running') return;

    const me = room.players.get(socket.id);
    const target = room.players.get(targetPlayerId);
    if (!me || !target) return;

    // 必须当前小时只有 1 人醒来且就是我
    const awake = getAwakePlayers(room, room.currentHour);
    if (awake.length !== 1 || awake[0].id !== me.id) {
      socket.emit('error:msg', '当前不可查看点数（仅单人醒来的时候可以）');
      return;
    }

    // 不能查看自己
    if (target.id === me.id) {
      socket.emit('error:msg', '不能查看自己的点数');
      return;
    }

    // 一小时只能查看一次：用 socket 临时标记（也可以用 room 临时映射）
    if (socket._peekUsedInHour === room.currentHour) {
      socket.emit('error:msg', '本小时你已经查看过一次了');
      return;
    }

    socket._peekUsedInHour = room.currentHour;
    socket.emit('hour:peek-result', {
      target: { id: target.id, name: target.name },
      wakeHour: target.wakeHour
    });
  });

  // 大盗选择共犯
  socket.on('post:choose', ({ roomId, targetPlayerId }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'post') return;
    if (room.thiefId !== socket.id) return; // 只有大盗可选

    const target = room.players.get(targetPlayerId);
    if (!target || target.id === socket.id) return;

    room.accompliceId = target.id;

    // 私信：互相知道
    const thiefSock = io.sockets.sockets.get(room.thiefId);
    const accSock = io.sockets.sockets.get(room.accompliceId);

    if (thiefSock) {
      thiefSock.emit('post:pair', {
        youAre: 'thief',
        partnerName: target.name
      });
    }
    if (accSock) {
      accSock.emit('post:pair', {
        youAre: 'accomplice',
        partnerName: room.players.get(room.thiefId)?.name
      });
    }

    endGame(room);
  });

  // 断开
  socket.on('disconnect', () => {
    leaveCleanup(socket);
  });
});

server.listen(PORT, () => {
  console.log(`Cheese Thief server running on http://localhost:${PORT}`);
});
