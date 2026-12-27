(() => {
  "use strict";

  // This adapter is loaded only outside the canonical production origin.
  // It deliberately has no fetch, Worker, Durable Object, or storage calls.
  if (window.DREnvironment?.canUseProductionBackend === true) {
    throw new Error("The local simulator must never load on the production website.");
  }

  const rounds = window.DiceRounds;
  if (!Array.isArray(rounds) || rounds.length !== 31) {
    throw new Error("The local simulator could not load the 31-round Dice Race combinations.");
  }

  const BOT_NAMES = Object.freeze([
    "Sir Rolls-a-Lot", "Dicey McDiceface", "Count Rollula", "Pip Squeak",
    "Professor Pips", "Captain Six", "The Randomizer", "Roll Model",
    "Baron von Bubbles", "Lucky Duck", "Duke of Dots", "Six Appeal",
    "Dice Vader", "Lady Luck", "Mister Misroll", "The Big Roller",
    "Chance McGee", "Rollover", "Dot Matrix", "Ace of Pips"
  ]);
  const LOCAL_PLAYER_ID = "sim-local-player";
  const COUNTDOWN_MS = 5000;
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
  const pendingBotIds = new Set();
  let botsPaused = false;
  let gameGeneration = 0;
  let onSessionEnded = null;

  function clonePlayer(player) {
    return {
      ...player,
      diceValues: [...(player.diceValues || [])],
      previewDiceValues: player.previewDiceValues ? [...player.previewDiceValues] : null
    };
  }

  function snapshot() {
    const session = state.session ? {
      ...state.session,
      serverTime: Date.now(),
      previousRoundResult: state.session.previousRoundResult ? { ...state.session.previousRoundResult } : null,
      winner: state.session.winner ? { ...state.session.winner } : null,
      players: state.session.players.map(clonePlayer)
    } : null;
    return {
      sessionId: state.sessionId,
      session,
      player: state.player ? clonePlayer(state.player) : null,
      replayTicket: state.replayTicket ? { ...state.replayTicket } : null,
      pendingReplay: state.pendingReplay ? { ...state.pendingReplay } : null,
      busy: state.busy,
      notice: state.notice,
      error: state.error,
      connectionError: "",
      contactVersion: state.contactVersion
    };
  }

  function syncLocalPlayer() {
    if (!state.session) {
      state.player = null;
      return;
    }
    const local = state.session.players.find(player => player.id === LOCAL_PLAYER_ID);
    state.player = local ? clonePlayer(local) : null;
  }

  function notify() {
    syncLocalPlayer();
    const value = snapshot();
    for (const listener of listeners) {
      try { listener(value); } catch {}
    }
  }

  function setBusy(value) {
    state.busy = value;
    notify();
  }

  function getPlayer(playerId) {
    return state.session?.players.find(player => player.id === playerId) || null;
  }

  function localPlayer() {
    return getPlayer(LOCAL_PLAYER_ID);
  }

  function diceFor(level) {
    const index = Math.max(1, Math.min(31, Number(level) || 1)) - 1;
    return [...rounds[index]];
  }

  function makePlayer(id, name, isCreator) {
    return {
      id,
      name,
      isCreator,
      currentRound: 1,
      diceValues: diceFor(1),
      previewRound: null,
      previewDiceValues: null,
      done: false,
      tie: false,
      ready: false,
      outcome: null,
      replayChoice: null,
      undoDone: null
    };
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

  function clearBotTimers(clearPending = false) {
    for (const timer of botTimers.values()) clearTimeout(timer);
    botTimers.clear();
    if (clearPending) pendingBotIds.clear();
  }

  function startCountdown() {
    const now = Date.now();
    state.session.roundGate = "countdown";
    state.session.countdownEndsAt = now + COUNTDOWN_MS;
    state.session.serverTime = now;
  }

  function makeSessionId() {
    return `SIM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  function createPlayers(playerName, totalPlayers, existingNames = null) {
    const localName = String(playerName || "You").trim().slice(0, 20) || "You";
    const bots = existingNames || shuffledNames(localName).slice(0, totalPlayers - 1);
    return [
      makePlayer(LOCAL_PLAYER_ID, localName, true),
      ...bots.slice(0, totalPlayers - 1).map((name, index) => makePlayer(`sim-bot-${index + 1}`, name, false))
    ];
  }

  function createSession(playerName, totalPlayers, existingNames = null) {
    clearBotTimers(true);
    gameGeneration++;
    botsPaused = false;
    const players = createPlayers(playerName, totalPlayers, existingNames);
    const sessionId = makeSessionId();
    state.sessionId = sessionId;
    state.session = {
      gameId: `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      sessionId,
      phase: "lobby",
      simulated: true,
      maxPlayers: totalPlayers,
      players,
      cycle: 1,
      roundRevision: 0,
      roundGate: "open",
      countdownEndsAt: Date.now(),
      serverTime: Date.now(),
      previousRoundResult: null,
      completionType: null,
      winner: null,
      historyPending: false
    };
    state.player = clonePlayer(players[0]);
    state.replayTicket = null;
    state.pendingReplay = null;
    state.notice = `Local simulation created with ${totalPlayers} players.`;
    state.error = "";
    state.connectionError = "";
    state.contactVersion++;
    notify();
    return { sessionId, session: snapshot().session, player: snapshot().player };
  }

  function scheduleBot(playerId, delay) {
    if (botsPaused || !pendingBotIds.has(playerId) || botTimers.has(playerId)) return;
    const generation = gameGeneration;
    const timer = setTimeout(() => runBotTurn(playerId, generation), Math.max(0, delay));
    botTimers.set(playerId, timer);
  }

  function scheduleBotsForCurrentRound() {
    if (state.session?.phase !== "playing") return;
    if (!pendingBotIds.size) {
      for (const player of state.session.players) {
        if (player.id !== LOCAL_PLAYER_ID && !player.done && !player.tie) pendingBotIds.add(player.id);
      }
    }
    if (botsPaused) return;

    const remainingCountdown = Math.max(0, (state.session.countdownEndsAt || 0) - Date.now());
    const pending = [...pendingBotIds].filter(id => {
      const player = getPlayer(id);
      return player && !player.done && !player.tie;
    });
    pending.forEach((id, index) => {
      // Stagger the bots so the user has time to inspect the screen and act.
      const delay = remainingCountdown + 2200 + index * 360 + Math.random() * 420;
      scheduleBot(id, delay);
    });
  }

  function activeUnfinishedPlayers() {
    return (state.session?.players || []).filter(player => !player.done);
  }

  function finishGame(winner, incomplete = false) {
    clearBotTimers(true);
    state.session.phase = "finished";
    state.session.completionType = incomplete ? "incomplete" : "normal";
    state.session.winner = {
      id: winner.id,
      name: winner.name,
      round: winner.currentRound
    };
    state.session.historyPending = false;
    state.session.roundGate = "open";
    state.replayTicket = incomplete ? null : {
      transferId: `sim-replay-${Date.now().toString(36)}`,
      nextPlayerToken: "LOCAL-SIMULATION",
      candidateSessionIds: [],
      recoveryDeadline: Date.now() + 15 * 60 * 1000
    };
    state.pendingReplay = null;
    state.notice = incomplete ? "Simulation ended with one remaining player." : `${winner.name} won the simulation!`;
  }

  function resetCycleStatuses() {
    for (const player of state.session.players) {
      player.done = false;
      player.tie = false;
      player.ready = false;
      player.previewRound = null;
      player.previewDiceValues = null;
      player.undoDone = null;
    }
  }

  function resolveRound(tied) {
    const session = state.session;
    if (!session || session.phase !== "playing") return false;
    const previousCycle = session.cycle;

    if (tied) {
      for (const player of session.players) {
        if (player.tie) {
          if (player.currentRound >= 31) {
            finishGame(player);
            return true;
          }
          player.currentRound++;
          player.diceValues = diceFor(player.currentRound);
          player.outcome = "tied";
        } else if (player.done) {
          player.outcome = "tied";
        } else {
          player.outcome = "redo";
        }
      }
    } else {
      for (const player of session.players) {
        player.outcome = player.done ? "advanced" : "redo";
      }
    }

    resetCycleStatuses();
    session.previousRoundResult = { cycle: previousCycle, tied: Boolean(tied) };
    session.cycle++;
    session.roundRevision++;
    startCountdown();
    clearBotTimers(true);
    for (const player of session.players) {
      if (player.id !== LOCAL_PLAYER_ID) pendingBotIds.add(player.id);
    }
    return true;
  }

  function submitDone(player) {
    if (player.currentRound >= 31) {
      finishGame(player);
      return { finished: true };
    }
    player.done = true;
    player.outcome = "advanced";
    player.undoDone = "current";
    player.currentRound++;
    player.diceValues = diceFor(player.currentRound);
    player.previewRound = player.currentRound;
    player.previewDiceValues = [...player.diceValues];

    const requiredDone = Math.max(1, state.session.players.length - 1);
    const doneCount = state.session.players.filter(item => item.done).length;
    if (doneCount >= requiredDone) resolveRound(false);
    return { finished: false };
  }

  function submitTie(player) {
    player.tie = true;
    const remaining = activeUnfinishedPlayers();
    if (remaining.length === 2 && remaining.every(item => item.tie)) {
      resolveRound(true);
      return true;
    }
    return false;
  }

  function runBotTurn(playerId, generation) {
    botTimers.delete(playerId);
    if (generation !== gameGeneration || state.session?.phase !== "playing") return;
    const bot = getPlayer(playerId);
    if (!bot || bot.done || bot.tie) {
      pendingBotIds.delete(playerId);
      return;
    }
    if (botsPaused) return;
    pendingBotIds.delete(playerId);

    const remaining = activeUnfinishedPlayers();
    const otherTie = remaining.find(player => player.id !== bot.id && player.tie);
    const finalRoundPending = remaining.some(player => player.currentRound >= 31);
    const canTie = remaining.length === 2 && !finalRoundPending && bot.currentRound < 31;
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
    if (!state.session || state.session.phase !== "lobby") throw new Error("Create a simulated game before starting.");
    setBusy(true);
    try {
      clearBotTimers(true);
      for (const player of state.session.players) {
        player.currentRound = 1;
        player.diceValues = diceFor(1);
        player.previewRound = null;
        player.previewDiceValues = null;
        player.done = false;
        player.tie = false;
        player.ready = false;
        player.outcome = null;
        player.undoDone = null;
        player.replayChoice = null;
      }
      state.session.phase = "playing";
      state.session.cycle = 1;
      state.session.roundRevision = 0;
      state.session.previousRoundResult = null;
      state.session.completionType = null;
      state.session.winner = null;
      state.session.historyPending = false;
      startCountdown();
      for (const player of state.session.players) {
        if (player.id !== LOCAL_PLAYER_ID) pendingBotIds.add(player.id);
      }
      state.notice = "Simulated game started. Other players will act automatically.";
      notify();
      scheduleBotsForCurrentRound();
      return { session: snapshot().session };
    } finally {
      setBusy(false);
    }
  }

  async function markDone(options = {}) {
    if (!state.session || state.session.phase !== "playing") throw new Error("There is no active simulated game.");
    if (state.busy) throw new Error("Another game action is being processed.");
    if (Date.now() < Number(state.session.countdownEndsAt || 0)) throw new Error("Wait for the countdown to finish.");
    const me = localPlayer();
    if (!me) throw new Error("Your simulated player is no longer in this game.");
    if (me.done || me.tie) return { duplicate: true, session: snapshot().session };

    const pendingTie = state.session.players.find(player => player.id !== me.id && player.tie);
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
      if (pendingTie) pendingTie.tie = false;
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
    if (!state.session || state.session.phase !== "playing") throw new Error("There is no active simulated game.");
    if (state.busy) throw new Error("Another game action is being processed.");
    if (Date.now() < Number(state.session.countdownEndsAt || 0)) throw new Error("Wait for the countdown to finish.");
    const me = localPlayer();
    if (!me || me.done || me.tie) return { duplicate: true, session: snapshot().session };
    const remaining = activeUnfinishedPlayers();
    if (remaining.length !== 2 || remaining.some(player => player.currentRound >= 31)) {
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

  async function markReady() {
    if (!state.session || state.session.phase !== "playing") throw new Error("There is no active simulated game.");
    const me = localPlayer();
    if (me) me.ready = true;
    notify();
    return { duplicate: false, session: snapshot().session };
  }

  async function undoDone(playerId) {
    const player = getPlayer(playerId);
    if (!player || !player.done || player.currentRound <= 1) throw new Error("There is no Done action to undo for that player.");
    player.currentRound--;
    player.diceValues = diceFor(player.currentRound);
    player.done = false;
    player.tie = false;
    player.outcome = null;
    player.previewRound = null;
    player.previewDiceValues = null;
    player.undoDone = null;
    if (player.id !== LOCAL_PLAYER_ID) pendingBotIds.add(player.id);
    notify();
    scheduleBotsForCurrentRound();
    return { reopened: false, session: snapshot().session };
  }

  async function adjustPlayerProgress(playerId, direction) {
    const player = getPlayer(playerId);
    if (!player || ![-1, 1].includes(Number(direction))) throw new Error("The requested player adjustment is invalid.");
    player.currentRound = Math.max(1, Math.min(31, player.currentRound + Number(direction)));
    player.diceValues = diceFor(player.currentRound);
    player.done = false;
    player.tie = false;
    player.outcome = null;
    player.previewRound = null;
    player.previewDiceValues = null;
    player.undoDone = null;
    if (player.id !== LOCAL_PLAYER_ID && state.session.phase === "playing") pendingBotIds.add(player.id);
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
    state.notice = message || "The local simulation ended.";
    state.error = "";
    state.connectionError = "";
    state.contactVersion++;
    notify();
    if (typeof onSessionEnded === "function") onSessionEnded(state.notice);
  }

  async function leave() {
    if (!state.session) return true;
    endSimulation("You left the game.");
    return true;
  }

  async function removePlayer(playerId) {
    if (!state.session) return false;
    const player = getPlayer(playerId);
    if (!player || player.id === LOCAL_PLAYER_ID) return false;
    const timer = botTimers.get(playerId);
    if (timer) clearTimeout(timer);
    botTimers.delete(playerId);
    pendingBotIds.delete(playerId);
    state.session.players = state.session.players.filter(item => item.id !== playerId);
    if (state.session.phase === "playing" && state.session.players.length === 1) {
      finishGame(state.session.players[0], true);
    } else if (state.session.phase === "playing" &&
        state.session.players.filter(item => item.done).length >= state.session.players.length - 1) {
      resolveRound(false);
    }
    notify();
    scheduleBotsForCurrentRound();
    return true;
  }

  async function destroy() {
    if (!state.session) return true;
    endSimulation("The simulated game was destroyed.");
    return true;
  }

  async function playAgainContinue() {
    if (!state.session || state.session.phase !== "finished" || state.session.completionType === "incomplete") {
      throw new Error("A completed simulated game is required to play again.");
    }
    const players = state.session.players;
    const totalPlayers = players.length;
    const localName = localPlayer()?.name || "You";
    const botNames = players.filter(player => player.id !== LOCAL_PLAYER_ID).map(player => player.name);
    createSession(localName, totalPlayers, botNames);
    await startGame();
    return { session: snapshot().session };
  }

  async function playAgainLeave() {
    endSimulation("You chose not to continue the simulated game.");
    return true;
  }

  function setBotsPaused(paused) {
    botsPaused = Boolean(paused);
    if (botsPaused) {
      clearBotTimers(false);
    } else {
      scheduleBotsForCurrentRound();
    }
    notify();
    return botsPaused;
  }

  function getSimulatorStatus() {
    return {
      paused: botsPaused,
      pendingPlayers: pendingBotIds.size,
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
    throw new Error("Real multiplayer connections are disabled in the development simulator.");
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
