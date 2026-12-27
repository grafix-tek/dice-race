(() => {
  "use strict";

  // This adapter runs only outside the canonical production origin. It never
  // contacts the Worker and never writes game state to browser storage.
  if (window.DREnvironment?.canUseProductionBackend === true) {
    throw new Error("The local development game adapter cannot run in Production.");
  }

  const rounds = window.DiceRounds;
  if (!Array.isArray(rounds) || rounds.length !== 31) {
    throw new Error("The local development game could not load the 31 Dice Race rounds.");
  }

  const BOT_NAMES = Object.freeze([
    "Sir Rolls-a-Lot", "Dicey McDiceface", "Count Rollula", "Pip Squeak",
    "Professor Pips", "Captain Six", "The Randomizer", "Roll Model",
    "Baron von Bubbles", "Lucky Duck", "Duke of Dots", "Six Appeal",
    "Dice Vader", "Lady Luck", "Mister Misroll", "The Big Roller",
    "Chance McGee", "Rollover", "Dot Matrix", "Ace of Pips"
  ]);
  const LOCAL_PLAYER_ID = "dev-local-player";
  const ROUND_START_DELAY_MS = 5000;
  const BOT_READY_BASE_DELAY_MS = 350;
  const BOT_READY_STAGGER_MS = 95;
  const BOT_TURN_BASE_DELAY_MS = 1800;
  const BOT_TURN_STAGGER_MS = 280;
  const BOT_TIE_CHANCE = 0.07;

  const state = {
    sessionId: null,
    session: null,
    player: null,
    replayTicket: null,
    pendingReplay: null,
    busy: false,
    notice: "",
    error: "",
    connectionError: "",
    contactVersion: 0
  };

  const listeners = new Set();
  const botTimers = new Map();
  const pendingReadyIds = new Set();
  const pendingBotIds = new Set();
  let botsPaused = false;
  let gameGeneration = 0;
  let onSessionEnded = null;

  const clampRound = value => Math.max(1, Math.min(31, Number(value) || 1));
  const diceFor = level => [...rounds[clampRound(level) - 1]];
  const timerKey = (kind, playerId) => `${kind}:${playerId}`;

  function clonePlayer(player) {
    return {
      ...player,
      diceValues: [...(player.diceValues || [])],
      previewDiceValues: player.previewDiceValues ? [...player.previewDiceValues] : null
    };
  }

  function gateFor(session, now = Date.now()) {
    if (!session || session.phase !== "playing") return null;
    if (session.readyPending) return "ready";
    return Number(session.countdownEndsAt || 0) > now ? "countdown" : "open";
  }

  function makePlayerSnapshot(player, session, canReopen) {
    const done = Boolean(player.done);
    const currentRound = Number(player.currentRound);
    const previousDone = canReopen && session.previousRound?.players.some(
      old => old.id === player.id && old.done
    );
    return {
      id: player.id,
      name: player.name,
      isCreator: Boolean(player.isCreator),
      currentRound,
      diceValues: diceFor(currentRound),
      done,
      tie: Boolean(player.tie),
      ready: Boolean(player.ready),
      undoDone: done ? "current" : previousDone ? "previous" : null,
      previewRound: Math.min(31, currentRound + (done ? 1 : 0)),
      previewDiceValues: diceFor(Math.min(31, currentRound + (done ? 1 : 0))),
      outcome: player.outcome || null,
      replayChoice: player.replayChoice || null
    };
  }

  function snapshot() {
    const now = Date.now();
    let session = null;
    if (state.session) {
      const source = state.session;
      const canReopen = source.phase === "playing" &&
        Boolean(source.previousRound) &&
        !source.players.some(player => player.done || player.tie) &&
        source.players.length === source.previousRound.players.length &&
        source.players.every(player => source.previousRound.players.some(old => old.id === player.id));
      const gate = gateFor(source, now);
      session = {
        gameId: source.gameId,
        sessionId: source.sessionId,
        phase: source.phase,
        simulated: true,
        cycle: Number(source.cycle),
        roundRevision: Number(source.roundRevision || 0),
        roundGate: gate,
        previousRoundResult: source.previousRoundResult
          ? { ...source.previousRoundResult }
          : null,
        countdownEndsAt: gate === "countdown" ? Number(source.countdownEndsAt) : null,
        serverTime: now,
        playerCount: source.players.length,
        maxPlayers: source.maxPlayers,
        players: source.players.map(player => makePlayerSnapshot(player, source, canReopen)),
        winner: source.winner ? { ...source.winner } : null,
        completionType: source.completionType || null,
        createdAt: source.createdAt,
        startedAt: source.startedAt || null,
        finishedAt: source.finishedAt || null,
        historyPending: false
      };
    }

    const local = state.session?.players.find(player => player.id === LOCAL_PLAYER_ID) || null;
    return {
      sessionId: state.sessionId,
      session,
      player: local ? clonePlayer(makePlayerSnapshot(local, state.session, false)) : null,
      replayTicket: state.replayTicket ? { ...state.replayTicket } : null,
      pendingReplay: state.pendingReplay ? { ...state.pendingReplay } : null,
      busy: state.busy,
      notice: state.notice,
      error: state.error,
      connectionError: "",
      contactVersion: state.contactVersion
    };
  }

  function notify() {
    const value = snapshot();
    state.player = value.player ? clonePlayer(value.player) : null;
    for (const listener of listeners) {
      try { listener(value); } catch (error) { console.error("Development game listener failed", error); }
    }
  }

  function setBusy(value) {
    state.busy = Boolean(value);
    notify();
  }

  function getPlayer(playerId) {
    return state.session?.players.find(player => player.id === playerId) || null;
  }

  function localPlayer() {
    return getPlayer(LOCAL_PLAYER_ID);
  }

  function shuffledNames(excludeName) {
    const excluded = String(excludeName || "").trim().toLocaleLowerCase();
    const names = BOT_NAMES.filter(name => name.toLocaleLowerCase() !== excluded);
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    return names;
  }

  function makePlayer(id, name, isCreator) {
    return {
      id,
      name,
      isCreator,
      currentRound: 1,
      done: false,
      tie: false,
      ready: false,
      outcome: null,
      replayChoice: null
    };
  }

  function clearBotTimers(clearPending = false) {
    for (const timer of botTimers.values()) clearTimeout(timer);
    botTimers.clear();
    if (clearPending) {
      pendingReadyIds.clear();
      pendingBotIds.clear();
    }
  }

  function makeSessionId() {
    return `DEV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  function createPlayers(playerName, totalPlayers, existingNames = null) {
    const localName = String(playerName || "You").trim().slice(0, 20) || "You";
    const names = existingNames || shuffledNames(localName).slice(0, totalPlayers - 1);
    return [
      makePlayer(LOCAL_PLAYER_ID, localName, true),
      ...names.slice(0, totalPlayers - 1).map((name, index) =>
        makePlayer(`dev-bot-${index + 1}`, name, false)
      )
    ];
  }

  function createSession(playerName, totalPlayers, existingNames = null) {
    clearBotTimers(true);
    gameGeneration++;
    botsPaused = false;
    const players = createPlayers(playerName, totalPlayers, existingNames);
    const now = Date.now();
    const sessionId = makeSessionId();
    state.sessionId = sessionId;
    state.session = {
      gameId: `dev-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      sessionId,
      phase: "lobby",
      maxPlayers: totalPlayers,
      players,
      cycle: 1,
      roundRevision: 0,
      readyPending: false,
      countdownEndsAt: null,
      serverTime: now,
      previousRoundResult: null,
      previousRound: null,
      completionType: null,
      winner: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null
    };
    state.player = clonePlayer(players[0]);
    state.replayTicket = null;
    state.pendingReplay = null;
    state.notice = `Development game created with ${totalPlayers} players.`;
    state.error = "";
    state.connectionError = "";
    state.contactVersion++;
    notify();
    return { sessionId, session: snapshot().session, player: snapshot().player };
  }

  function startCountdown() {
    const session = state.session;
    if (!session?.readyPending || session.players.length < 2 ||
        !session.players.every(player => player.ready)) return false;

    const now = Date.now();
    session.readyPending = false;
    session.countdownEndsAt = now + ROUND_START_DELAY_MS;
    session.serverTime = now;
    pendingReadyIds.clear();

    pendingBotIds.clear();
    for (const player of session.players) {
      if (player.id !== LOCAL_PLAYER_ID && !player.done && !player.tie) {
        pendingBotIds.add(player.id);
      }
    }
    scheduleBotsForCurrentRound();
    return true;
  }

  function prepareRoundStart() {
    const session = state.session;
    if (!session) return;
    clearBotTimers(true);
    for (const player of session.players) player.ready = false;
    session.readyPending = true;
    session.countdownEndsAt = null;
    session.serverTime = Date.now();
    for (const player of session.players) {
      if (player.id !== LOCAL_PLAYER_ID) pendingReadyIds.add(player.id);
    }
    scheduleBotReadiness();
  }

  function scheduleTimer(key, callback, delay) {
    if (botsPaused || botTimers.has(key)) return;
    const generation = gameGeneration;
    const timer = setTimeout(() => {
      botTimers.delete(key);
      callback(generation);
    }, Math.max(0, delay));
    botTimers.set(key, timer);
  }

  function scheduleBotReadiness() {
    if (botsPaused || gateFor(state.session) !== "ready") return;
    const ids = [...pendingReadyIds];
    ids.forEach((playerId, index) => {
      const player = getPlayer(playerId);
      if (!player || player.ready) {
        pendingReadyIds.delete(playerId);
        return;
      }
      scheduleTimer(timerKey("ready", playerId), generation => {
        runBotReady(playerId, generation);
      }, BOT_READY_BASE_DELAY_MS + index * BOT_READY_STAGGER_MS + Math.random() * 220);
    });
  }

  function runBotReady(playerId, generation) {
    if (generation !== gameGeneration || botsPaused || gateFor(state.session) !== "ready") return;
    const player = getPlayer(playerId);
    if (!player || player.ready) {
      pendingReadyIds.delete(playerId);
      return;
    }
    player.ready = true;
    pendingReadyIds.delete(playerId);
    startCountdown();
    notify();
    if (gateFor(state.session) !== "ready") scheduleBotsForCurrentRound();
    else scheduleBotReadiness();
  }

  function scheduleBotsForCurrentRound() {
    const session = state.session;
    if (!session || session.phase !== "playing" || gateFor(session) === "ready") return;

    for (const player of session.players) {
      if (player.id !== LOCAL_PLAYER_ID && !player.done && !player.tie) {
        pendingBotIds.add(player.id);
      }
    }
    if (botsPaused) return;

    const now = Date.now();
    const remainingCountdown = Math.max(0, Number(session.countdownEndsAt || 0) - now);
    const pending = [...pendingBotIds].filter(id => {
      const player = getPlayer(id);
      return player && !player.done && !player.tie;
    });
    pending.forEach((id, index) => {
      const delay = remainingCountdown + BOT_TURN_BASE_DELAY_MS +
        index * BOT_TURN_STAGGER_MS + Math.random() * 360;
      scheduleTimer(timerKey("play", id), generation => runBotTurn(id, generation), delay);
    });
  }

  function activeUnfinishedPlayers() {
    return (state.session?.players || []).filter(player => !player.done);
  }

  function clearInvalidTies() {
    const session = state.session;
    if (!session) return;
    const unfinished = activeUnfinishedPlayers();
    if (unfinished.length !== 2 || unfinished.some(player => player.currentRound === 31)) {
      for (const player of session.players) player.tie = false;
    }
  }

  function finishGame(winner, incomplete = false) {
    const session = state.session;
    if (!session) return;
    clearBotTimers(true);
    session.phase = "finished";
    session.completionType = incomplete ? "incomplete" : "completed";
    session.finishedAt = Date.now();
    session.readyPending = false;
    session.countdownEndsAt = null;
    session.winner = {
      playerId: winner.id,
      id: winner.id,
      name: winner.name,
      round: winner.currentRound
    };
    session.previousRound = null;
    session.previousRoundResult = null;
    state.replayTicket = incomplete ? null : {
      transferId: `dev-replay-${Date.now().toString(36)}`,
      nextPlayerToken: "DEVELOPMENT-LOCAL",
      candidateSessionIds: [],
      recoveryDeadline: Date.now() + 15 * 60 * 1000
    };
    state.pendingReplay = null;
    state.notice = incomplete
      ? "Development game ended with one remaining player."
      : `${winner.name} won the development game!`;
  }

  function resetRoundStatuses() {
    for (const player of state.session.players) {
      player.done = false;
      player.tie = false;
      player.ready = false;
    }
  }

  function resolveCycle(tied = false) {
    const session = state.session;
    if (!session || session.phase !== "playing") return false;

    const previousCycle = Number(session.cycle);
    const previous = {
      cycle: previousCycle,
      tied: Boolean(tied),
      players: session.players.map(player => ({
        id: player.id,
        done: Boolean(player.done),
        delta: (tied || player.done) && player.currentRound < 31 ? 1 : 0
      }))
    };

    for (const player of session.players) {
      if (tied || player.done) {
        if (player.currentRound < 31) player.currentRound++;
        player.outcome = "advanced";
      } else {
        player.outcome = "redo";
      }
    }

    session.previousRound = previous;
    session.previousRoundResult = { cycle: previousCycle, tied: Boolean(tied) };
    session.cycle++;
    // Production changes the cycle here but leaves round_revision unchanged.
    resetRoundStatuses();
    prepareRoundStart();
    return true;
  }

  function submitDone(player) {
    const session = state.session;
    if (player.currentRound === 31) {
      finishGame(player);
      return { finished: true };
    }

    player.done = true;
    player.outcome = null;
    // Production stores Done as a pending submission. The player's base level
    // does not advance until the whole round resolves.
    session.previousRound = null;

    const requiredDone = Math.max(1, session.players.length - 1);
    const doneCount = session.players.filter(item => item.done).length;
    if (doneCount >= requiredDone) resolveCycle(false);
    return { finished: false };
  }

  function submitTie(player) {
    const session = state.session;
    player.tie = true;
    player.outcome = null;
    session.previousRound = null;
    const tieCount = session.players.filter(item => item.tie).length;
    if (tieCount === 2) {
      resolveCycle(true);
      return true;
    }
    return false;
  }

  function runBotTurn(playerId, generation) {
    if (generation !== gameGeneration || botsPaused || state.session?.phase !== "playing") return;
    const bot = getPlayer(playerId);
    if (!bot || bot.done || bot.tie) {
      pendingBotIds.delete(playerId);
      return;
    }

    const gate = gateFor(state.session);
    if (gate === "ready") return;
    if (gate === "countdown") {
      pendingBotIds.add(playerId);
      scheduleTimer(timerKey("play", playerId), nextGeneration => runBotTurn(playerId, nextGeneration),
        Math.max(100, Number(state.session.countdownEndsAt || 0) - Date.now() + 120));
      return;
    }

    pendingBotIds.delete(playerId);
    const unfinished = activeUnfinishedPlayers();
    const otherTie = unfinished.find(player => player.id !== bot.id && player.tie);
    const finalRoundPending = unfinished.some(player => player.currentRound === 31);
    const canTie = unfinished.length === 2 && !finalRoundPending && bot.currentRound < 31;

    if (canTie && otherTie) {
      submitTie(bot);
    } else if (canTie && Math.random() < BOT_TIE_CHANCE) {
      submitTie(bot);
    } else {
      submitDone(bot);
    }

    notify();
    scheduleBotsForCurrentRound();
  }

  function createSimulation(playerName, totalPlayers) {
    const count = Number(totalPlayers);
    if (!Number.isInteger(count) || count < 2 || count > 20) {
      throw new Error("Choose a total player count from 2 through 20.");
    }
    return createSession(playerName, count);
  }

  async function startGame() {
    if (!state.session || state.session.phase !== "lobby") {
      throw new Error("Create a development game before starting.");
    }
    if (state.session.players.length < 2) {
      throw new Error("At least 2 players are needed to start.");
    }
    setBusy(true);
    try {
      clearBotTimers(true);
      const session = state.session;
      for (const player of session.players) {
        player.currentRound = 1;
        player.done = false;
        player.tie = false;
        player.ready = false;
        player.outcome = null;
        player.replayChoice = null;
      }
      session.phase = "playing";
      session.cycle = 1;
      session.roundRevision = 0;
      session.previousRoundResult = null;
      session.previousRound = null;
      session.completionType = null;
      session.winner = null;
      session.startedAt = Date.now();
      session.finishedAt = null;
      state.replayTicket = null;
      state.pendingReplay = null;
      prepareRoundStart();
      state.notice = "Development game started. Other players will Ready Up automatically.";
      notify();
      return { session: snapshot().session };
    } finally {
      setBusy(false);
    }
  }

  async function markReady() {
    const session = state.session;
    if (!session || session.phase !== "playing") {
      throw new Error("There is no active development game.");
    }
    const me = localPlayer();
    if (!me) throw new Error("Your development player is no longer in this game.");
    if (me.ready) return { duplicate: true, session: snapshot().session };
    if (gateFor(session) !== "ready") {
      throw new Error("The game is not waiting for Ready.");
    }

    me.ready = true;
    const started = startCountdown();
    state.notice = "";
    notify();
    if (started) scheduleBotsForCurrentRound();
    return { duplicate: false, session: snapshot().session };
  }

  async function markDone(options = {}) {
    const session = state.session;
    if (!session || session.phase !== "playing") throw new Error("There is no active development game.");
    if (state.busy) throw new Error("Another game action is being processed.");
    if (gateFor(session) !== "open") throw new Error("Wait until the round starts before pressing Done.");

    const me = localPlayer();
    if (!me) throw new Error("Your development player is no longer in this game.");
    if (me.done) return { duplicate: true, session: snapshot().session };
    if (me.tie) throw new Error("You have already submitted Tie for this round.");

    const pendingTie = session.players.find(player => player.id !== me.id && player.tie);
    if (pendingTie && options.confirmTieConflict !== true) {
      return {
        duplicate: false,
        tieConfirmationRequired: true,
        pendingTiePlayerName: pendingTie.name,
        session: snapshot().session
      };
    }

    setBusy(true);
    try {
      submitDone(me);
      state.notice = "";
      notify();
      scheduleBotsForCurrentRound();
      return { duplicate: false, lateSubmission: false, session: snapshot().session };
    } finally {
      setBusy(false);
    }
  }

  async function markTie() {
    const session = state.session;
    if (!session || session.phase !== "playing") throw new Error("There is no active development game.");
    if (state.busy) throw new Error("Another game action is being processed.");
    if (gateFor(session) !== "open") throw new Error("Wait until the round starts before pressing Tie.");

    const me = localPlayer();
    if (!me) throw new Error("Your development player is no longer in this game.");
    if (me.done) throw new Error("You have already submitted Done for this round.");
    if (me.tie) return { duplicate: true, session: snapshot().session };
    const unfinished = activeUnfinishedPlayers();
    if (unfinished.length !== 2 || unfinished.some(player => player.currentRound === 31)) {
      throw new Error("Tie is available only to the final two unfinished players before the final level.");
    }

    setBusy(true);
    try {
      const resolved = submitTie(me);
      state.notice = "";
      notify();
      scheduleBotsForCurrentRound();
      return { duplicate: false, lateSubmission: false, tied: resolved, session: snapshot().session };
    } finally {
      setBusy(false);
    }
  }

  async function undoDone(playerId, scope) {
    const session = state.session;
    const target = getPlayer(playerId);
    if (!session || session.phase !== "playing" || !target) {
      throw new Error("That player is no longer in the active development game.");
    }

    if (scope === "current" && target.done) {
      target.done = false;
      target.outcome = null;
      session.roundRevision++;
      clearInvalidTies();
      notify();
      scheduleBotsForCurrentRound();
      return { reopened: false, session: snapshot().session };
    }

    const previous = session.previousRound;
    const canReopen = Boolean(previous) &&
      !session.players.some(player => player.done || player.tie) &&
      session.players.length === previous.players.length &&
      session.players.every(player => previous.players.some(old => old.id === player.id));
    const oldTarget = previous?.players.find(player => player.id === target.id);
    if (scope !== "previous" || !canReopen || !oldTarget?.done) {
      throw new Error("That Done can no longer be undone. Individual level corrections are still available.");
    }

    const oldPlayers = previous.players;
    for (const player of session.players) {
      const old = oldPlayers.find(entry => entry.id === player.id);
      const keepDone = old.done && player.id !== target.id && player.currentRound > 1;
      player.currentRound = clampRound(player.currentRound - old.delta);
      player.done = Boolean(keepDone);
      player.tie = false;
      player.ready = false;
      player.outcome = null;
    }
    session.cycle = previous.cycle;
    session.roundRevision++;
    session.readyPending = false;
    session.countdownEndsAt = null;
    session.previousRound = null;
    session.previousRoundResult = null;
    clearBotTimers(true);
    state.notice = "";
    notify();
    scheduleBotsForCurrentRound();
    return { reopened: true, session: snapshot().session };
  }

  async function adjustPlayerProgress(playerId, direction) {
    const session = state.session;
    const target = getPlayer(playerId);
    const step = Number(direction);
    if (!session || session.phase !== "playing" || !target || ![-1, 1].includes(step)) {
      throw new Error("The requested player adjustment is invalid.");
    }

    const baseRound = target.currentRound;
    if (target.done) {
      const effectiveRound = Math.min(31, baseRound + 1);
      const adjustedEffectiveRound = clampRound(effectiveRound + step);
      if (adjustedEffectiveRound === 1 && baseRound === 1 && step === -1) {
        target.currentRound = 1;
        target.done = false;
        target.outcome = null;
      } else {
        target.currentRound = adjustedEffectiveRound - 1;
      }
    } else {
      target.currentRound = clampRound(baseRound + step);
    }

    target.outcome = null;
    clearInvalidTies();
    session.roundRevision++;
    notify();
    scheduleBotsForCurrentRound();
    return { session: snapshot().session };
  }

  function endSimulation(message) {
    clearBotTimers(true);
    gameGeneration++;
    state.sessionId = null;
    state.session = null;
    state.player = null;
    state.replayTicket = null;
    state.pendingReplay = null;
    state.busy = false;
    state.notice = message || "The development game ended.";
    state.error = "";
    state.connectionError = "";
    state.contactVersion++;
    notify();
    if (typeof onSessionEnded === "function") onSessionEnded(state.notice);
  }

  async function leave() {
    if (!state.session) return true;
    endSimulation("You left the development game.");
    return true;
  }

  async function removePlayer(playerId) {
    const session = state.session;
    if (!session) return false;
    const player = getPlayer(playerId);
    if (!player || player.id === LOCAL_PLAYER_ID) return false;

    if (!["lobby", "playing"].includes(session.phase)) return false;
    const gateBefore = gateFor(session);
    const keyReady = timerKey("ready", playerId);
    const keyPlay = timerKey("play", playerId);
    if (botTimers.has(keyReady)) clearTimeout(botTimers.get(keyReady));
    if (botTimers.has(keyPlay)) clearTimeout(botTimers.get(keyPlay));
    botTimers.delete(keyReady);
    botTimers.delete(keyPlay);
    pendingReadyIds.delete(playerId);
    pendingBotIds.delete(playerId);
    session.players = session.players.filter(item => item.id !== playerId);
    if (session.phase === "playing") {
      session.roundRevision++;
      session.previousRound = null;
    }

    if (session.phase === "playing" && session.players.length === 1) {
      finishGame(session.players[0], true);
    } else if (session.phase === "playing" && session.players.length > 1) {
      if (gateBefore === "ready") {
        if (session.players.every(item => item.ready)) startCountdown();
      } else if (gateBefore === "open") {
        clearInvalidTies();
        const doneCount = session.players.filter(item => item.done).length;
        if (doneCount >= Math.max(1, session.players.length - 1)) resolveCycle(false);
      }
    }

    notify();
    if (gateFor(session) === "ready") scheduleBotReadiness();
    else scheduleBotsForCurrentRound();
    return true;
  }

  async function destroy() {
    if (!state.session) return true;
    endSimulation("The development game was destroyed.");
    return true;
  }

  async function playAgainContinue() {
    if (!state.session || state.session.phase !== "finished" || state.session.completionType === "incomplete") {
      throw new Error("A completed development game is required to play again.");
    }
    const players = state.session.players;
    const localName = localPlayer()?.name || "You";
    const botNames = players.filter(player => player.id !== LOCAL_PLAYER_ID).map(player => player.name);
    createSession(localName, players.length, botNames);
    await startGame();
    return { session: snapshot().session };
  }

  async function playAgainLeave() {
    endSimulation("You chose not to continue the development game.");
    return true;
  }

  function setBotsPaused(paused) {
    botsPaused = Boolean(paused);
    if (botsPaused) {
      clearBotTimers(false);
    } else if (gateFor(state.session) === "ready") {
      scheduleBotReadiness();
    } else {
      scheduleBotsForCurrentRound();
    }
    notify();
    return botsPaused;
  }

  function getSimulatorStatus() {
    return {
      paused: botsPaused,
      pendingPlayers: pendingReadyIds.size + pendingBotIds.size,
      totalPlayers: state.session?.players.length || 0
    };
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getState() {
    return snapshot();
  }

  function noBackendOperation() {
    throw new Error("Real multiplayer connections are disabled in the Development Environment.");
  }

  window.DRSimulator = Object.freeze({
    subscribe,
    getState,
    createSimulation,
    create: noBackendOperation,
    join: noBackendOperation,
    resumeSaved: async () => false,
    refresh: async () => false,
    startPolling() {},
    stop() { clearBotTimers(true); },
    startGame,
    markDone,
    markTie,
    markReady,
    undoDone,
    adjustPlayerProgress,
    leave,
    removePlayer,
    destroy,
    playAgainContinue,
    playAgainLeave,
    abandonLocalConnection: endSimulation,
    setSessionEndedHandler(handler) { onSessionEnded = handler; },
    setBotsPaused,
    getSimulatorStatus
  });
})();
