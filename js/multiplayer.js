(() => {
  "use strict";

  const api = window.DRApi;
  const storage = window.DRStorage;
  const state = {
    sessionId: null,
    token: null,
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

  let listeners = new Set();
  let pollTimer = null;
  let pollBusy = false;
  let mutationGeneration = 0;
  let recoveryTimer = null;
  let recoveryBusy = false;
  let recoveryMode = false;
  let recoveryAttempt = 0;
  let candidateIndex = 0;
  let knownDestinationId = null;
  let onSessionEnded = null;

  function snapshot() {
    return {
      sessionId: state.sessionId,
      session: state.session,
      player: state.player,
      replayTicket: state.replayTicket,
      pendingReplay: state.pendingReplay,
      busy: state.busy,
      notice: state.notice,
      error: state.error,
      connectionError: state.connectionError,
      contactVersion: state.contactVersion
    };
  }

  function notify() {
    const value = snapshot();
    for (const listener of listeners) {
      try { listener(value); } catch {}
    }
  }

  function setMessage(message = "", error = "") {
    state.notice = message;
    state.error = error;
    notify();
  }

  function isTransportNotice(message) {
    return /^(Could not reach the Dice Race game service|The request timed out|Connection lost\.)/i.test(message || "");
  }

  function markContact() {
    state.connectionError = "";
    if (isTransportNotice(state.notice)) state.notice = "";
    if (isTransportNotice(state.error)) state.error = "";
    state.contactVersion++;
  }

  function setConnectionError(error) {
    const message = error?.message || "Game connection unavailable.";
    state.connectionError = isTransportNotice(message) ? "Connection lost. Retrying…" : message;
    notify();
  }

  function setBusy(value) {
    state.busy = value;
    notify();
  }

  function clearTimers() {
    if (pollTimer) clearTimeout(pollTimer);
    if (recoveryTimer) clearTimeout(recoveryTimer);
    pollTimer = null;
    recoveryTimer = null;
  }

  function stopPolling() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  function currentManaged() {
    return { sessionId: state.sessionId, playerToken: state.token };
  }

  function validManaged(value) {
    return value && /^\d{6}$/.test(String(value.sessionId || "")) &&
      /^[a-f0-9]{64}$/i.test(String(value.playerToken || ""));
  }

  function updateFromResponse(data, sessionId = state.sessionId, token = state.token) {
    if (!data) return;
    markContact();
    if (/^Reconnecting (to your game|your Play Again transfer)/.test(state.notice)) state.notice = "";
    if (data.session) state.session = data.session;
    if (data.player) state.player = data.player;
    if (data.replayTicket && data.session?.phase === "finished") {
      state.replayTicket = data.replayTicket;
      const pending = {
        sourceSessionId: sessionId,
        ticket: data.replayTicket,
        choice: data.player?.replayChoice || null,
        knownDestinationId: knownDestinationId || null,
        savedAt: Date.now()
      };
      state.pendingReplay = pending;
      storage.setPendingReplay(pending);
    }
    if (data.transferPending) {
      knownDestinationId = data.nextSessionId || knownDestinationId;
      if (state.pendingReplay) {
        state.pendingReplay = { ...state.pendingReplay, knownDestinationId };
        storage.setPendingReplay(state.pendingReplay);
      }
    }
    notify();
  }

  function pollDelay() {
    const phase = state.session?.phase;
    if (phase === "lobby") return 4000;
    if (phase === "playing") return ["ready", "countdown"].includes(state.session?.roundGate) ? 750 : 1800;
    if (phase === "finished") return 3000;
    if (phase === "transfer_pending") return 1400;
    return 3000;
  }

  function schedulePoll(delay = pollDelay()) {
    stopPolling();
    if (!state.sessionId || !state.token) return;
    pollTimer = setTimeout(() => refresh(), delay);
  }

  function isReplayContinuation() {
    return state.pendingReplay?.choice === "continue" &&
      state.pendingReplay?.ticket?.nextPlayerToken &&
      Array.isArray(state.pendingReplay?.ticket?.candidateSessionIds);
  }

  function endLocalSession(message, silent = false) {
    clearTimers();
    mutationGeneration++;
    recoveryMode = false;
    knownDestinationId = null;
    recoveryAttempt = 0;
    candidateIndex = 0;
    state.connectionError = "";
    state.sessionId = null;
    state.token = null;
    state.session = null;
    state.player = null;
    state.replayTicket = null;
    state.pendingReplay = null;
    storage.clearManaged();
    const endingMessage = silent ? "" : (message || "This game session has ended.");
    setMessage(endingMessage);
    if (typeof onSessionEnded === "function") onSessionEnded(endingMessage);
  }

  function updateSessionCredentials(sessionId, token, data) {
    state.sessionId = String(sessionId);
    state.token = String(token);
    storage.setManaged(state.sessionId, state.token);
    if (data) updateFromResponse(data, state.sessionId, state.token);
  }

  async function create(playerName) {
    setBusy(true);
    setMessage("Creating your game…");
    try {
      const data = await api.create(playerName);
      if (!storage.setManaged(data.sessionId, data.playerToken)) {
        try { await api.post(data.sessionId, "leave", data.playerToken, {}); } catch {}
        throw new Error("This browser could not securely save your player connection. Enable site storage and try again.");
      }
      state.sessionId = data.sessionId;
      state.token = data.playerToken;
      state.session = data.session || null;
      state.player = data.player || null;
      state.replayTicket = null;
      state.pendingReplay = null;
      markContact();
      setMessage("Game created. Invite your players.");
      startPolling();
      notify();
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function join(playerName, sessionId) {
    if (!/^\d{6}$/.test(String(sessionId))) throw new Error("Enter the six-digit game number.");
    setBusy(true);
    setMessage("Joining game…");
    try {
      const data = await api.join(String(sessionId), playerName);
      if (!storage.setManaged(sessionId, data.playerToken)) {
        try { await api.post(sessionId, "leave", data.playerToken, {}); } catch {}
        throw new Error("This browser could not securely save your player connection. Enable site storage and try again.");
      }
      state.sessionId = String(sessionId);
      state.token = data.playerToken;
      state.session = data.session || null;
      state.player = data.player || null;
      state.replayTicket = null;
      state.pendingReplay = null;
      markContact();
      setMessage("You're in. Waiting for the creator to start.");
      startPolling();
      notify();
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function resumeSaved() {
    const saved = storage.load();
    if (!validManaged(saved.managed)) return false;
    state.sessionId = saved.managed.sessionId;
    state.token = saved.managed.playerToken;
    state.pendingReplay = saved.pendingReplay || null;
    if (state.pendingReplay?.choice === "continue") {
      setMessage("Reconnecting your Play Again transfer…");
      try {
        const data = await api.get(state.sessionId, state.token);
        if (data.transferPending) {
          state.session = null;
          state.player = null;
          knownDestinationId = data.nextSessionId || state.pendingReplay.knownDestinationId || null;
          state.pendingReplay = { ...state.pendingReplay, knownDestinationId };
          storage.setPendingReplay(state.pendingReplay);
          await recoverReplay();
          return true;
        }
        updateFromResponse(data);
        startPolling();
        return true;
      } catch (error) {
        if (error.code === "session_destroyed") {
          endLocalSession("The game was destroyed.");
          return false;
        }
        if (error.status === 404 || error.status === 401) {
          state.session = null;
          state.player = null;
          notify();
          await recoverReplay();
          return true;
        }
        setConnectionError(error);
        schedulePoll(5000);
        return true;
      }
    }

    setMessage("Reconnecting to your game…");
    try {
      const data = await api.reconnect(state.sessionId, state.token);
      if (data.transferPending) {
        markContact();
        recoveryMode = state.pendingReplay?.choice === "continue";
        knownDestinationId = data.nextSessionId || null;
        if (state.pendingReplay) {
          state.pendingReplay = { ...state.pendingReplay, knownDestinationId };
          storage.setPendingReplay(state.pendingReplay);
          await recoverReplay();
          return true;
        }
      }
      updateFromResponse(data);
      startPolling();
      return true;
    } catch (error) {
      if (error.status === 404 || error.status === 401) {
        endLocalSession("Your previous game is no longer available on this device.");
        return false;
      }
      setConnectionError(error);
      schedulePoll(5000);
      return true;
    }
  }

  function startPolling() {
    stopPolling();
    if (state.sessionId && state.token) schedulePoll();
  }

  async function refresh(force = false) {
    if (pollBusy || !state.sessionId || !state.token) return;
    if (state.busy && !force) { schedulePoll(); return; }
    pollBusy = true;
    const generation = mutationGeneration;
    const sessionId = state.sessionId;
    const token = state.token;
    try {
      const data = await api.get(sessionId, token);
      if (generation !== mutationGeneration || sessionId !== state.sessionId || token !== state.token) return;
      if (data.transferPending) {
        markContact();
        recoveryMode = state.pendingReplay?.choice === "continue";
        if (recoveryMode) {
          state.session = null;
          state.player = null;
        }
        knownDestinationId = data.nextSessionId || knownDestinationId;
        if (state.pendingReplay?.choice === "continue") {
          state.pendingReplay = { ...state.pendingReplay, knownDestinationId };
          storage.setPendingReplay(state.pendingReplay);
          await recoverReplay();
          return;
        }
        setMessage("Connecting the next game…");
      } else {
        updateFromResponse(data);
      }
    } catch (error) {
      if (generation !== mutationGeneration || sessionId !== state.sessionId || token !== state.token) return;
      if (error.code === "session_destroyed") {
        endLocalSession("The game was destroyed.");
        return;
      }
      if ((error.status === 404 || error.status === 401) && isReplayContinuation()) {
        recoveryMode = true;
        state.session = null;
        state.player = null;
        notify();
        await recoverReplay();
        return;
      }
      if (error.status === 404 || error.status === 401) {
        endLocalSession(error.code === "invalid_player_token"
          ? "You are no longer registered in this game."
          : "This game session has ended.");
        return;
      }
      setConnectionError(error);
    } finally {
      pollBusy = false;
      if (state.sessionId && state.token && !recoveryBusy && !recoveryMode) schedulePoll();
    }
  }

  async function action(actionName, body = {}) {
    if (!state.sessionId || !state.token) throw new Error("There is no active game connection.");
    if (state.busy) throw new Error("Another game action is being saved.");
    const sessionId = state.sessionId;
    const token = state.token;
    mutationGeneration++;
    setBusy(true);
    state.error = "";
    try {
      const data = await api.post(sessionId, actionName, token, body);
      if (data.session) updateFromResponse(data);
      else if (data.transferPending) {
        knownDestinationId = data.nextSessionId || knownDestinationId;
        setMessage("The next game is being connected…");
      } else if (data.sessionEnded || data.destroyed || data.terminating) {
        // The next poll or explicit leave handler will resolve local credentials.
      }
      await refresh(true);
      return data;
    } finally {
      setBusy(false);
      if (state.sessionId && state.token && !recoveryMode) schedulePoll();
    }
  }

  async function startGame() {
    return action("start", {});
  }

  async function markDone(options = {}) {
    const session = state.session;
    if (!session?.gameId || !Number.isSafeInteger(session.cycle)) throw new Error("The current round is not ready for a Done action.");
    // Capture the visible game/cycle now. Never substitute a later polled cycle.
    const expected = { gameId: session.gameId, cycle: session.cycle, revision: session.roundRevision ?? 0, confirmTieConflict: options.confirmTieConflict === true };
    return action("done", expected);
  }

  async function markTie() {
    const session = state.session;
    if (!session?.gameId || !Number.isSafeInteger(session.cycle)) throw new Error("The current round is not ready for a Tie action.");
    return action("tie", { gameId: session.gameId, cycle: session.cycle, revision: session.roundRevision ?? 0 });
  }

  async function markReady() {
    const session = state.session;
    if (!session?.gameId || !Number.isSafeInteger(session.cycle)) throw new Error("The game is not waiting for Ready.");
    return action("ready", {gameId:session.gameId, cycle:session.cycle, revision:session.roundRevision ?? 0});
  }

  async function undoDone(playerId, scope) {
    const session = state.session;
    if (!session?.gameId || !Number.isSafeInteger(session.cycle)) throw new Error("No active round to correct.");
    return action("undo-done", {playerId, scope, gameId:session.gameId, cycle:session.cycle, revision:session.roundRevision ?? 0});
  }

  async function adjustPlayerProgress(playerId, direction) {
    return action("adjust-player-progress", { playerId, direction });
  }

  async function leave() {
    if (!state.sessionId || !state.token) return;
    const sessionId = state.sessionId;
    const token = state.token;
    setBusy(true);
    try {
      await api.post(sessionId, "leave", token, {});
      endLocalSession("You left the game.");
      return true;
    } catch (error) {
      if (error.status === 404 || error.status === 401) {
        endLocalSession("This game session has already ended.");
        return true;
      }
      setMessage(error.message, error.message);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function removePlayer(playerId) {
    if (!playerId) return;
    return action("remove-player", { playerId });
  }

  async function destroy() {
    if (!state.sessionId || !state.token) return;
    const sessionId = state.sessionId;
    const token = state.token;
    mutationGeneration++;
    setBusy(true);
    try {
      await api.post(sessionId, "destroy", token, {});
      endLocalSession("The game was destroyed.");
      return true;
    } catch (error) {
      if (error.status === 404 || error.status === 401) {
        endLocalSession("This game session has already ended.");
        return true;
      }
      setMessage(error.message, error.message);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function playAgainContinue() {
    const ticket = state.replayTicket || state.pendingReplay?.ticket;
    if (!ticket?.transferId || !ticket?.nextPlayerToken || !Array.isArray(ticket.candidateSessionIds)) {
      throw new Error("The secure Play Again information is not available yet. Wait a moment and try again.");
    }
    const pending = {
      sourceSessionId: state.sessionId,
      ticket,
      choice: "continue",
      knownDestinationId: knownDestinationId || null,
      savedAt: Date.now()
    };
    if (!storage.setPendingReplay(pending)) {
      throw new Error("This browser could not save the secure Play Again recovery information. The vote was not sent.");
    }
    state.pendingReplay = pending;
    setBusy(true);
    setMessage("Your Play Again choice is being recorded…");
    try {
      const data = await api.post(state.sessionId, "play-again", state.token, {
        choice: "continue",
        transferId: ticket.transferId
      });
      if (data.nextSessionId) {
        knownDestinationId = data.nextSessionId;
        state.pendingReplay = { ...pending, knownDestinationId };
        storage.setPendingReplay(state.pendingReplay);
      }
      if (data.transferred || data.transferPending || data.sessionEnded) {
        await recoverReplay();
      } else {
        setMessage(data.awaitingPlayers
          ? "Your choice is saved. Waiting for the other players…"
          : "Your choice is saved.");
        await refresh();
      }
      return data;
    } catch (error) {
      // The vote may have reached the server even if its response was lost.
      setMessage(`${error.message} Checking whether your choice was received…`);
      await refresh();
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function playAgainLeave() {
    setBusy(true);
    try {
      await api.post(state.sessionId, "play-again", state.token, { choice: "leave" });
      endLocalSession("", true);
      return true;
    } catch (error) {
      if (error.status === 404 || error.status === 401) {
        endLocalSession("The previous game has ended.");
        return true;
      }
      setMessage(error.message, error.message);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function recoverReplay() {
    if (recoveryBusy || !isReplayContinuation()) return;
    recoveryMode = true;
    recoveryBusy = true;
    stopPolling();
    const pending = state.pendingReplay;
    const ticket = pending.ticket;
    const sourceSessionId = pending.sourceSessionId;
    const generation = mutationGeneration;
    const deadline = Number(ticket.recoveryDeadline || 0);
    if (deadline && Date.now() >= deadline) {
      recoveryBusy = false;
      endLocalSession("The Play Again connection window expired. You can start a new game.");
      return;
    }

    const candidates = ticket.candidateSessionIds.map(String).filter(id => /^\d{6}$/.test(id));
    const known = pending.knownDestinationId || knownDestinationId;
    let candidate = known && candidates.includes(String(known)) ? String(known) : candidates[candidateIndex] || candidates[0];
    if (!candidate) {
      recoveryBusy = false;
      setMessage("The Play Again recovery information is incomplete.");
      return;
    }

    let checkingCancellation = true;
    try {
      // A creator may destroy a finished game after a participant votes to replay.
      // The archive keeps a cancellation marker even after temporary storage is erased.
      const cancellation = await api.post(sourceSessionId, "replay-cancelled", state.token, { transferId: ticket.transferId });
      if (generation !== mutationGeneration || !isReplayContinuation()) return;
      if (cancellation.cancelled) {
        endLocalSession("The game was destroyed.");
        return;
      }
      checkingCancellation = false;
      markContact();
      setMessage("Connecting your next game…");
      const data = await api.get(candidate, ticket.nextPlayerToken);
      if (generation !== mutationGeneration || !isReplayContinuation()) return;
      if (data.session && data.player) {
        updateSessionCredentials(candidate, ticket.nextPlayerToken, data);
        state.pendingReplay = null;
        state.replayTicket = null;
        storage.setManaged(candidate, ticket.nextPlayerToken);
        state.pendingReplay = null;
        storage.setPendingReplay(null);
        knownDestinationId = null;
        recoveryAttempt = 0;
        candidateIndex = 0;
        recoveryMode = false;
        setMessage(data.session.phase === "transfer_pending"
          ? "Your new game is being activated…"
          : "You're in the new game.");
        startPolling();
        return;
      }
      if (data.transferPending && data.nextSessionId) {
        state.pendingReplay = { ...pending, knownDestinationId: data.nextSessionId };
        storage.setPendingReplay(state.pendingReplay);
        knownDestinationId = data.nextSessionId;
      }
    } catch (error) {
      if (generation !== mutationGeneration || !isReplayContinuation()) return;
      if (checkingCancellation) {
        setConnectionError(error);
      } else if (error.status === 401) {
        // This candidate belongs to a different active game. Try the next candidate.
        candidateIndex = Math.min(candidateIndex + 1, Math.max(0, candidates.length - 1));
        knownDestinationId = null;
        state.pendingReplay = { ...pending, knownDestinationId: null };
        storage.setPendingReplay(state.pendingReplay);
      } else if (error.status !== 404 && error.status !== 409) {
        setMessage(error.message);
      }
      // A 404 can mean the authorized destination has not been allocated yet.
      // Retry the same candidate rather than sweeping the namespace.
    } finally {
      recoveryBusy = false;
    }

    if (generation !== mutationGeneration || !isReplayContinuation()) return;
    if (deadline && Date.now() >= deadline) {
      endLocalSession("The Play Again connection window expired. You can start a new game.");
      return;
    }
    recoveryAttempt += 1;
    const delay = Math.min(12000, 1800 * (2 ** Math.min(recoveryAttempt - 1, 3)));
    recoveryTimer = setTimeout(() => recoverReplay(), delay);
  }

  function abandonLocalConnection(message) {
    endLocalSession(message || "The saved game connection was cleared.");
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getState() {
    return snapshot();
  }

  window.DRMultiplayer = Object.freeze({
    subscribe,
    getState,
    create,
    join,
    resumeSaved,
    refresh,
    startPolling,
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
    abandonLocalConnection,
    setSessionEndedHandler(handler) { onSessionEnded = handler; },
    stop() { clearTimers(); }
  });
})();
