// One game room: the lobby, and the race while it runs.
import { DurableObject } from 'cloudflare:workers';
import { KARTS } from '../public/js/shared/karts.js';
import { TRACKS } from '../public/js/shared/tracks.js';
import { BOT_CHOICES, MAX_PLAYERS, PROTOCOL, SEND_MS } from '../public/js/shared/wire.js';
import { RaceSession } from './session.js';

const IDLE_MS = 6 * 60 * 60 * 1000; // delete rooms after 6 hours without activity
const NAME_MAX = 14;
const MAX_SOCKETS = 14;
const HOLD_SEAT_MS = 2 * 60_000; // someone offline longer than this loses their seat
const MAX_MESSAGE = 600;
const MAX_PER_SECOND = 60;

/**
 * The lobby is kept in storage, so it survives the room sleeping. A race lives only in
 * memory: its timer keeps the room awake, and if the room restarts everyone is back in the lobby.
 */
export class RaceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.session = null;
    this.timer = null;
    this.traffic = new WeakMap(); // socket -> messages this second
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) ?? null;
    });
    // Answer keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** RPC: claim this room. Returns false if the code is already in use. */
  async create(code) {
    if (this.room) return false;
    this.room = { code, hostId: null, players: [], bots: 'smart', lastActivity: Date.now() };
    await this.save();
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    return true;
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server); // hibernation-friendly accept
    server.serializeAttachment({ playerId: null });
    if (!this.room) this.fail(server, 'NO_ROOM', "That room doesn't exist, or it has expired.");
    else if (this.ctx.getWebSockets().length > MAX_SOCKETS) this.fail(server, 'FULL', 'That room is full.');
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    if (!this.room) return;
    const idle = Date.now() - this.room.lastActivity;
    if (idle < IDLE_MS || this.session) {
      await this.ctx.storage.setAlarm(Date.now() + Math.max(60_000, IDLE_MS - idle));
      return;
    }
    for (const ws of this.ctx.getWebSockets()) this.fail(ws, 'NO_ROOM', 'This room expired.');
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  // ---------------------------------------------------------------- messages

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE || !this.room || this.tooFast(ws)) return;
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const playerId = ws.deserializeAttachment()?.playerId ?? null;
    if (msg.t === 'join') return this.onJoin(ws, msg);
    if (!playerId) return;
    switch (msg.t) {
      case 'k': return this.onKart(ws, playerId, msg);
      case 'u': return this.session?.use(playerId);
      case 'w': return this.session?.swap(playerId);
      case 'me': return this.onMe(playerId, msg);
      case 'bots': return this.onBots(playerId, msg);
      case 'start': return this.onStart(ws, playerId);
      case 'leave': return this.onLeave(ws, playerId);
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close(); // finish the closing handshake, so the browser can reconnect at once
    } catch {
      // Already closed.
    }
    return this.onGone(ws);
  }

  async webSocketError(ws) {
    return this.onGone(ws);
  }

  tooFast(ws) {
    const second = Math.floor(Date.now() / 1000);
    const seen = this.traffic.get(ws);
    if (seen?.second === second) return ++seen.count > MAX_PER_SECOND;
    this.traffic.set(ws, { second, count: 1 });
    return false;
  }

  async onJoin(ws, msg) {
    const r = this.room;
    if (msg.v !== PROTOCOL) return this.fail(ws, 'VERSION', 'A new version of the game is out. Please refresh the page.');
    let player = typeof msg.token === 'string' ? r.players.find((p) => p.token === msg.token) : null;
    if (player) {
      // Returning: give them their seat back, and close any older tab of theirs.
      for (const other of this.socketsOf(player.id)) if (other !== ws) this.fail(other, 'REPLACED', 'You joined from another tab.');
    } else {
      if (r.players.length >= MAX_PLAYERS) {
        // Someone who left earlier may be holding a seat they no longer need.
        const spare = r.players.find((p) => !p.connected && !this.session?.seats.has(p.id));
        if (!spare) return this.fail(ws, 'FULL', 'That room is full.');
        r.players = r.players.filter((p) => p !== spare);
      }
      player = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), kart: 'comet', flag: 'fox', map: TRACKS[0].id };
      player.name = this.freeName(cleanName(msg.name) || 'Player');
      r.players.push(player);
    }
    player.connected = true;
    player.goneAt = null;
    player.link = crypto.randomUUID(); // which connection is theirs now
    this.choose(player, msg);
    ws.serializeAttachment({ playerId: player.id, link: player.link });
    this.pickHost();
    this.send(ws, { t: 'welcome', you: player.id, token: player.token });
    await this.changed();
    if (this.session) {
      this.sendRace(ws, player.id);
      const resume = this.session.resume(player.id);
      if (resume) this.send(ws, resume);
    }
  }

  onKart(ws, playerId, msg) {
    const correction = this.session?.report(playerId, msg.c, msg.k, Date.now());
    if (correction) this.send(ws, correction);
  }

  async onMe(playerId, msg) {
    const player = this.player(playerId);
    if (!player) return;
    this.choose(player, msg);
    await this.changed();
  }

  async onBots(playerId, msg) {
    if (playerId !== this.room.hostId || !BOT_CHOICES.includes(msg.level)) return;
    this.room.bots = msg.level;
    await this.changed();
  }

  async onStart(ws, playerId) {
    const r = this.room;
    if (playerId !== r.hostId || this.session) return;
    const now = Date.now();
    r.players = r.players.filter((p) => p.connected || now - (p.goneAt ?? 0) < HOLD_SEAT_MS);
    // Someone who dropped out a moment ago still gets a place; a bot drives until they are back.
    const grid = [...r.players].sort(() => Math.random() - 0.5);
    this.session = new RaceSession({ trackId: this.votedMap(), players: grid, bots: r.bots, seed: Math.floor(Math.random() * 2 ** 31), now });
    for (const p of r.players) if (!p.connected) this.session.leave(p.id);
    this.timer = setInterval(() => this.tick(), SEND_MS);
    await this.changed();
    for (const socket of this.ctx.getWebSockets()) {
      const id = socket.deserializeAttachment()?.playerId;
      if (id) this.sendRace(socket, id);
    }
  }

  async onLeave(ws, playerId) {
    ws.serializeAttachment({ playerId: null });
    this.session?.leave(playerId);
    this.room.players = this.room.players.filter((p) => p.id !== playerId);
    this.pickHost();
    await this.changed();
    ws.close(1000, 'bye');
  }

  async onGone(ws) {
    const { playerId, link } = ws.deserializeAttachment() ?? {};
    if (!playerId || !this.room) return;
    const player = this.player(playerId);
    if (!player || player.link !== link) return; // they already reconnected elsewhere
    player.connected = false;
    player.goneAt = Date.now();
    this.session?.leave(playerId);
    this.pickHost();
    await this.changed();
  }

  // ---------------------------------------------------------------- the race

  tick() {
    const { session } = this;
    if (!session) return;
    const now = Date.now();
    session.tick(now);
    const text = JSON.stringify(session.snapshot(now));
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.playerId) this.sendText(ws, text);
    if (session.over) this.endRace();
  }

  endRace() {
    clearInterval(this.timer);
    const rows = this.session.results();
    this.session = null;
    this.timer = null;
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.playerId) this.send(ws, { t: 'results', rows });
    this.ctx.waitUntil(this.changed());
  }

  sendRace(ws, playerId) {
    this.send(ws, { t: 'race', ...this.session.info(playerId) });
  }

  // ---------------------------------------------------------------- helpers

  player(id) {
    return this.room.players.find((p) => p.id === id);
  }

  choose(player, { kart, flag, map }) {
    if (Object.hasOwn(KARTS, String(kart))) player.kart = kart;
    if (typeof flag === 'string' && /^([a-z]{2,12}|custom:.{1,24})$/su.test(flag)) player.flag = flag;
    if (TRACKS.some((t) => t.id === map)) player.map = map;
  }

  freeName(name) {
    const taken = new Set(this.room.players.map((p) => p.name.toLowerCase()));
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name.slice(0, NAME_MAX - 2)} ${n}`;
    return free;
  }

  /** The map with most votes. On a tie the host's pick wins if it is one of them. */
  votedMap() {
    const votes = {};
    for (const p of this.room.players) if (p.connected) votes[p.map] = (votes[p.map] ?? 0) + 1;
    const most = Math.max(...Object.values(votes));
    const tied = Object.keys(votes).filter((m) => votes[m] === most);
    const host = this.player(this.room.hostId)?.map;
    return tied.includes(host) ? host : tied[0];
  }

  pickHost() {
    const r = this.room;
    if (this.player(r.hostId)?.connected) return;
    r.hostId = (r.players.find((p) => p.connected) ?? r.players[0])?.id ?? null;
  }

  async changed() {
    this.room.lastActivity = Date.now();
    const message = {
      t: 'lobby', code: this.room.code, host: this.room.hostId, bots: this.room.bots, racing: Boolean(this.session),
      players: this.room.players.map(({ id, name, kart, flag, map, connected }) => ({ id, name, kart, flag, map, connected })),
    };
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.playerId) this.send(ws, message);
    await this.save();
  }

  save() {
    return this.ctx.storage.put('room', this.room);
  }

  socketsOf(playerId) {
    return this.ctx.getWebSockets().filter((ws) => ws.deserializeAttachment()?.playerId === playerId);
  }

  send(ws, message) {
    this.sendText(ws, JSON.stringify(message));
  }

  sendText(ws, text) {
    try {
      ws.send(text);
    } catch {
      // Closing; webSocketClose will deal with it.
    }
  }

  /** An error the browser should not retry after. */
  fail(ws, code, text) {
    ws.serializeAttachment({ playerId: null });
    this.send(ws, { t: 'fatal', code, text });
    try {
      ws.close(4000, code);
    } catch {
      // Already closed.
    }
  }
}

function cleanName(name) {
  return String(name ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
}
