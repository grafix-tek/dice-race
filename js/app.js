(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const mp = window.DRMultiplayer;
  const storage = window.DRStorage;
  const screenIds = [
    "homeScreen", "createScreen", "joinScreen", "lobbyScreen", "countdownScreen",
    "playingScreen", "resultsScreen", "finishedScreen", "transferScreen", "endedScreen"
  ];
  const dots = {
    1: [[2,2]],
    2: [[0,0],[4,4]],
    3: [[0,0],[2,2],[4,4]],
    4: [[0,0],[4,0],[0,4],[4,4]],
    5: [[0,0],[4,0],[2,2],[0,4],[4,4]],
    6: [[0,0],[4,0],[0,2],[4,2],[0,4],[4,4]]
  };
  let view = "home";
  let gameState = mp.getState();
  let localNotice = "";
  let countdownTimer = null;
  let wakeLock = null;
  let wakePending = false;
  let sessionFromUrl = new URLSearchParams(location.search).get("session") || "";
  let returnToJoinAfterEnd = /^\d{6}$/.test(sessionFromUrl);

  function activeSession() {
    return Boolean(gameState.session && gameState.sessionId);
  }

  function meFromSnapshot() {
    const players = gameState.session?.players || [];
    return players.find(player => player.id === gameState.player?.id) || null;
  }

  function isCreator() {
    const me = meFromSnapshot();
    return Boolean(me?.isCreator || gameState.player?.isCreator);
  }

  function showView(next) {
    view = next;
    render();
  }

  function setLocalNotice(message) {
    localNotice = message || "";
    renderNotice();
  }

  function renderNotice() {
    $("appNotice").textContent = gameState.error || gameState.notice || localNotice || "";
  }

  function showMenu(open) {
    $("appMenu").classList.toggle("open", open);
    $("menuBackdrop").hidden = !open;
    $("menuButton").setAttribute("aria-expanded", String(open));
    $("appMenu").setAttribute("aria-hidden", String(!open));
    $("appMenu").inert = !open;
    if (open) $("closeMenuButton").focus();
    else $("menuButton").focus();
  }

  function openQrOverlay() {
    const qr = $("inviteQr");
    if (qr.hidden || !qr.src) return;
    const enlargedQr = $("enlargedInviteQr");
    enlargedQr.src = qr.src;
    enlargedQr.alt = qr.alt;
    $("qrOverlay").hidden = false;
    $("closeQrButton").focus();
  }

  function closeQrOverlay() {
    $("qrOverlay").hidden = true;
    $("enlargeQrButton").focus();
  }

  function renderPlayerList(container, players, allowRemove) {
    container.replaceChildren();
    for (const player of players) {
      const li = document.createElement("li");
      const identity = document.createElement("div");
      identity.className = "player-identity";
      const avatar = document.createElement("span");
      avatar.className = "player-avatar";
      avatar.textContent = (player.name || "?").trim().slice(0, 1).toUpperCase();
      const nameWrap = document.createElement("div");
      const name = document.createElement("div");
      name.className = "player-name";
      name.textContent = player.name || "Player";
      const meta = document.createElement("div");
      meta.className = "player-meta";
      const tags = [];
      if (player.isCreator) tags.push("Creator");
      if (player.id === gameState.player?.id) tags.push("You");
      if (player.currentRound) tags.push(`Round ${player.currentRound}`);
      meta.textContent = tags.join(" · ");
      nameWrap.append(name, meta);
      identity.append(avatar, nameWrap);
      li.append(identity);

      const right = document.createElement("div");
      right.className = "player-badges";
      if (player.done) right.append(makeBadge("Done", "good"));
      if (player.ready) right.append(makeBadge("Ready", "good"));
      if (player.outcome === "advanced") right.append(makeBadge("Advanced", "good"));
      if (player.outcome === "redo") right.append(makeBadge("Repeat", "wait"));
      if (allowRemove && isCreator() && player.id !== gameState.player?.id) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-player";
        remove.textContent = "Remove";
        remove.disabled = gameState.busy;
        remove.addEventListener("click", () => removePlayer(player));
        right.append(remove);
      }
      li.append(right);
      container.append(li);
    }
  }

  function makeBadge(label, kind = "") {
    const badge = document.createElement("span");
    badge.className = `mini-badge ${kind}`.trim();
    badge.textContent = label;
    return badge;
  }

  async function removePlayer(player) {
    if (!confirm(`Remove ${player.name} from this game? Their participation will remain in the game's history.`)) return;
    try {
      await mp.removePlayer(player.id);
      setLocalNotice(`${player.name} was removed from the game.`);
    } catch (error) {
      setLocalNotice(error.message);
    }
  }

  function renderLobby(session) {
    const players = session.players || [];
    const creator = isCreator();
    $("lobbyCount").textContent = `${players.length} / ${session.maxPlayers || 20} players`;
    $("lobbySessionId").textContent = session.sessionId || gameState.sessionId;
    const inviteUrl = `${location.origin}${location.pathname}?session=${encodeURIComponent(session.sessionId || gameState.sessionId)}`;
    $("inviteLink").value = inviteUrl;
    const qr = $("inviteQr");
    qr.hidden = false;
    qr.referrerPolicy = "no-referrer";
    qr.alt = `QR code invitation for Dice Race game ${session.sessionId || gameState.sessionId}`;
    qr.src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=2&data=${encodeURIComponent(inviteUrl)}`;
    qr.onerror = () => { qr.hidden = true; };
    renderPlayerList($("lobbyRoster"), players, true);
    $("startGameButton").hidden = !creator;
    $("startGameButton").disabled = gameState.busy || players.length < 2;
    $("startGameButton").textContent = gameState.busy ? "Starting…" : "Start Game";
    $("lobbyHint").textContent = creator
      ? (players.length < 2 ? "At least 2 players to start" : "You're the creator. Start when everyone is ready.")
      : "Waiting for the creator to start";
    $("destroyGameButton").hidden = !creator;
    $("destroyGameButton").disabled = gameState.busy;
  }

  function renderDice(values, round) {
    const board = $("diceBoard");
    board.replaceChildren();
    const saved = storage.load();
    const primary = saved.primaryColor || storage.defaultPrimary;
    const secondary = saved.secondaryColor || storage.defaultSecondary;
    board.style.setProperty("--die-primary", primary);
    board.style.setProperty("--die-secondary", secondary);
    for (const value of values || []) {
      const die = document.createElement("div");
      die.className = `die ${round <= 6 || value % 2 === 0 ? "primary-die" : "secondary-die"}`;
      die.setAttribute("role", "img");
      die.setAttribute("aria-label", `Die showing ${value}`);
      const positions = dots[value] || [];
      for (const [x, y] of positions) {
        const pip = document.createElement("span");
        pip.className = "pip";
        pip.style.gridColumn = String(x + 1);
        pip.style.gridRow = String(y + 1);
        die.append(pip);
      }
      board.append(die);
    }
  }

  function renderPlaying(session) {
    const me = meFromSnapshot();
    if (!me) return;
    const players = session.players || [];
    const doneCount = players.filter(player => player.done).length;
    const needed = Math.max(1, players.length - 1);
    $("roundHeading").textContent = `Round ${me.currentRound} / 31`;
    $("playingCount").textContent = `${players.length} players`;
    $("myPlayerName").textContent = me.name;
    $("myRoundStatus").textContent = `Your round · ${me.done ? "Done recorded" : "Play your dice"}`;
    $("roundProgress").style.width = `${Math.max(0, Math.min(100, (me.currentRound / 31) * 100))}%`;
    $("doneSummary").textContent = `${doneCount} of ${players.length} players done · ${needed} needed to resolve`;
    renderDice(me.diceValues, me.currentRound);

    const others = $("otherPlayersStatus");
    others.replaceChildren();
    for (const player of players) {
      if (player.id === me.id) continue;
      const chip = document.createElement("span");
      chip.className = `player-chip ${player.done ? "done" : ""}`;
      const dot = document.createElement("span");
      dot.className = "dot";
      const name = document.createElement("span");
      name.textContent = `${player.name}${player.done ? " · Done" : " · Playing"}`;
      chip.append(dot, name);
      if (isCreator()) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-player";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Remove ${player.name}`);
        remove.disabled = gameState.busy;
        remove.addEventListener("click", () => removePlayer(player));
        chip.append(remove);
      }
      others.append(chip);
    }
    $("doneButton").disabled = gameState.busy || me.done;
    $("doneButton").textContent = me.done ? "Done ✓" : (gameState.busy ? "Saving…" : "Done");
  }

  function renderResults(session) {
    const me = meFromSnapshot();
    const players = session.players || [];
    const readyCount = players.filter(player => player.ready).length;
    $("resultsHeading").textContent = `Round ${session.cycle || me?.currentRound || 1} results`;
    $("readyCount").textContent = `${readyCount} / ${players.length} ready`;
    if (me?.outcome === "advanced") {
      $("myOutcomeHeading").textContent = "You advanced!";
      $("myOutcomeText").textContent = `Your next round is ${me.currentRound}.`;
    } else {
      $("myOutcomeHeading").textContent = "Repeat this round";
      $("myOutcomeText").textContent = `Your round remains ${me?.currentRound || 1}. You'll get another chance when everyone is ready.`;
    }
    renderPlayerList($("resultsRoster"), players, true);
    $("readyButton").disabled = gameState.busy || Boolean(me?.ready);
    $("readyButton").textContent = me?.ready ? "Ready ✓" : (gameState.busy ? "Saving…" : "Ready for Next Round");
  }

  function renderFinished(session) {
    const incomplete = session.completionType === "incomplete";
    const winner = session.winner || {};
    $("finishedEyebrow").textContent = incomplete ? "INCOMPLETE GAME" : "GAME COMPLETE";
    $("finishedHeading").textContent = incomplete ? "Incomplete winner" : "We have a winner!";
    $("winnerName").textContent = winner.name || "Winner";
    $("winnerDetail").textContent = incomplete
      ? `The game ended at round ${winner.round || "?"}.`
      : "First player to complete all 31 rounds.";
    $("historyStatus").textContent = session.historyPending
      ? "Saving the permanent game history…"
      : "Permanent game history saved.";

    $("replayChoices").hidden = incomplete;
    $("incompleteActions").hidden = !incomplete;
    if (incomplete) return;

    const me = meFromSnapshot();
    const choice = me?.replayChoice || null;
    const hasTicket = Boolean(gameState.replayTicket?.transferId || gameState.pendingReplay?.ticket?.transferId);
    const waiting = choice === "continue";
    const leaving = choice === "leave";
    $("playAgainButton").disabled = gameState.busy || waiting || leaving || !hasTicket;
    $("playAgainButton").textContent = waiting ? "Choice Saved ✓" : (!hasTicket ? "Preparing Play Again…" : "Play Again");
    $("leaveAfterGameButton").disabled = gameState.busy || waiting || leaving;
    $("leaveAfterGameButton").textContent = leaving ? "Leaving…" : "Leave Game";
    $("replayStatus").textContent = waiting
      ? "Your choice is locked in. Waiting for the other players…"
      : leaving
        ? "Your choice to leave has been recorded."
        : hasTicket
          ? "Each player chooses independently. At least two players must continue."
          : "Preparing your secure continuation information…";
  }

  function renderCountdown(session) {
    const remaining = Math.max(0, Number(session.countdownEndsAt || 0) - Date.now());
    const count = Math.max(1, Math.ceil(remaining / 1000));
    $("countdownValue").textContent = remaining <= 0 ? "…" : String(count);
  }

  function updateHeader() {
    const phase = gameState.session?.phase;
    const active = activeSession() && ["lobby", "countdown", "playing", "results"].includes(phase);
    $("leaveGameButton").hidden = !active;
    $("leaveGameButton").disabled = gameState.busy;
    $("leaveGameButton").textContent = gameState.busy ? "Please wait…" : "Leave Game";
    $("menuReturnButton").hidden = !activeSession();
    $("menuHomeButton").hidden = activeSession();
    $("menuDestroyButton").hidden = !(activeSession() && isCreator() && ["lobby", "countdown", "playing", "results"].includes(phase));
    $("menuDestroyButton").disabled = gameState.busy;
  }

  async function syncWakeLock() {
    const phase = gameState.session?.phase;
    const wanted = ["countdown", "playing", "results"].includes(phase) && !document.hidden;
    if (!wanted) {
      if (wakeLock) {
        const old = wakeLock;
        wakeLock = null;
        try { await old.release(); } catch {}
      }
      return;
    }
    if (wakeLock || wakePending || !navigator.wakeLock?.request) return;
    wakePending = true;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (!["countdown", "playing", "results"].includes(gameState.session?.phase) || document.hidden) {
        await lock.release();
        return;
      }
      wakeLock = lock;
      lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; });
    } catch {
      // Wake lock is an enhancement. Gameplay remains available without it.
    } finally {
      wakePending = false;
    }
  }

  function render() {
    for (const id of screenIds) $(id).hidden = true;

    if (activeSession()) {
      const phase = gameState.session.phase;
      if (phase === "lobby") {
        $("lobbyScreen").hidden = false;
        renderLobby(gameState.session);
      } else if (phase === "countdown") {
        $("countdownScreen").hidden = false;
        renderCountdown(gameState.session);
        renderPlayerList($("countdownRoster"), gameState.session.players || [], true);
      } else if (phase === "playing") {
        $("playingScreen").hidden = false;
        renderPlaying(gameState.session);
      } else if (phase === "results") {
        $("resultsScreen").hidden = false;
        renderResults(gameState.session);
      } else if (phase === "finished") {
        $("finishedScreen").hidden = false;
        renderFinished(gameState.session);
      } else if (phase === "transfer_pending") {
        $("transferScreen").hidden = false;
      } else {
        $(view + "Screen") && ($(view + "Screen").hidden = false);
      }
    } else if (gameState.pendingReplay?.choice === "continue") {
      $("transferScreen").hidden = false;
    } else {
      const target = `${view}Screen`;
      if ($(target)) $(target).hidden = false;
      if (view === "join" && sessionFromUrl) $("sessionCode").value = sessionFromUrl;
    }

    updateHeader();
    $("createForm").querySelector('button[type="submit"]').disabled = gameState.busy;
    $("joinForm").querySelector('button[type="submit"]').disabled = gameState.busy;
    renderNotice();
    syncWakeLock();
    if (gameState.session?.phase === "countdown") {
      if (!countdownTimer) countdownTimer = setInterval(() => {
        if (gameState.session?.phase === "countdown") renderCountdown(gameState.session);
        else { clearInterval(countdownTimer); countdownTimer = null; }
      }, 200);
    } else if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  async function submitCreate(event) {
    event.preventDefault();
    const name = $("createName").value.trim();
    if (!name) return setLocalNotice("Enter your first name.");
    try {
      setLocalNotice("");
      await mp.create(name);
      view = "home";
      sessionFromUrl = "";
      history.replaceState({}, "", location.pathname);
      render();
    } catch (error) {
      setLocalNotice(error.message);
    }
  }

  async function submitJoin(event) {
    event.preventDefault();
    const name = $("joinName").value.trim();
    const sessionId = $("sessionCode").value.trim();
    if (!name) return setLocalNotice("Enter your first name.");
    if (!/^\d{6}$/.test(sessionId)) return setLocalNotice("Enter a six-digit game number.");
    try {
      setLocalNotice("");
      await mp.join(name, sessionId);
      view = "home";
      sessionFromUrl = "";
      history.replaceState({}, "", location.pathname);
      render();
    } catch (error) {
      setLocalNotice(error.message);
    }
  }

  async function copyText(value, successMessage) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const temp = document.createElement("textarea");
        temp.value = value;
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.append(temp);
        temp.select();
        const ok = document.execCommand("copy");
        temp.remove();
        if (!ok) throw new Error("Copy is not available in this browser.");
      }
      setLocalNotice(successMessage);
    } catch {
      setLocalNotice("Copy is unavailable. You can select and copy the text manually.");
    }
  }

  $("menuButton").addEventListener("click", () => showMenu(true));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("appMenu").classList.contains("open")) showMenu(false);
  });
  $("closeMenuButton").addEventListener("click", () => showMenu(false));
  $("menuBackdrop").addEventListener("click", () => showMenu(false));
  $("menuReturnButton").addEventListener("click", () => showMenu(false));
  $("menuHomeButton").addEventListener("click", () => { showMenu(false); showView("home"); });
  $("menuDestroyButton").addEventListener("click", async () => {
    showMenu(false);
    if (!confirm("Destroy this game for everyone? Players will be disconnected.")) return;
    try { await mp.destroy(); } catch (error) { setLocalNotice(error.message); }
  });

  $("createGameButton").addEventListener("click", () => { setLocalNotice(""); showView("create"); $("createName").focus(); });
  $("joinGameButton").addEventListener("click", () => { setLocalNotice(""); showView("join"); $("joinName").focus(); });
  document.querySelectorAll("[data-go-home]").forEach(button => button.addEventListener("click", () => showView("home")));
  $("createForm").addEventListener("submit", submitCreate);
  $("joinForm").addEventListener("submit", submitJoin);
  $("sessionCode").addEventListener("input", () => { $("sessionCode").value = $("sessionCode").value.replace(/\D/g, "").slice(0, 6); });

  $("copyCodeButton").addEventListener("click", () => copyText($("lobbySessionId").textContent, "Game number copied."));
  $("copyLinkButton").addEventListener("click", () => copyText($("inviteLink").value, "Invitation link copied."));
  $("enlargeQrButton").addEventListener("click", openQrOverlay);
  $("closeQrButton").addEventListener("click", closeQrOverlay);
  $("qrOverlay").addEventListener("click", event => {
    if (event.target === $("qrOverlay")) closeQrOverlay();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("qrOverlay").hidden) closeQrOverlay();
  });
  $("startGameButton").addEventListener("click", async () => {
    try { setLocalNotice(""); await mp.startGame(); } catch (error) { setLocalNotice(error.message); }
  });
  $("destroyGameButton").addEventListener("click", async () => {
    if (!confirm("Destroy this game for everyone? This cannot be undone.")) return;
    try { await mp.destroy(); } catch (error) { setLocalNotice(error.message); }
  });
  $("doneButton").addEventListener("click", async () => {
    try { setLocalNotice(""); await mp.markDone(); } catch (error) { setLocalNotice(error.message); }
  });
  $("readyButton").addEventListener("click", async () => {
    try { setLocalNotice(""); await mp.markReady(); } catch (error) { setLocalNotice(error.message); }
  });
  $("playAgainButton").addEventListener("click", async () => {
    try { setLocalNotice(""); await mp.playAgainContinue(); } catch (error) { setLocalNotice(error.message); }
  });
  $("leaveAfterGameButton").addEventListener("click", async () => {
    if (!confirm("Leave this completed game? Your choice cannot be changed.")) return;
    try { await mp.playAgainLeave(); } catch (error) { setLocalNotice(error.message); }
  });
  $("acknowledgeIncompleteButton").addEventListener("click", async () => {
    try { await mp.leave(); } catch (error) { setLocalNotice(error.message); }
  });
  $("leaveGameButton").addEventListener("click", async () => {
    if (!confirm("Leave this game? The other players can continue.")) return;
    try { await mp.leave(); } catch (error) { setLocalNotice(error.message); }
  });
  $("endedHomeButton").addEventListener("click", () => {
    if (returnToJoinAfterEnd) {
      $("sessionCode").value = sessionFromUrl;
      showView("join");
    } else showView("home");
    setLocalNotice("");
  });

  document.addEventListener("visibilitychange", syncWakeLock);
  window.addEventListener("focus", syncWakeLock);

  $("fullscreenButton").addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setLocalNotice("Full screen is not supported by this browser. You can still play normally.");
    }
    $("fullscreenButton").textContent = document.fullscreenElement ? "×" : "⛶";
    $("fullscreenButton").setAttribute("aria-label", document.fullscreenElement ? "Exit full screen" : "Enter full screen");
  });
  document.addEventListener("fullscreenchange", () => {
    $("fullscreenButton").textContent = document.fullscreenElement ? "×" : "⛶";
    $("fullscreenButton").setAttribute("aria-label", document.fullscreenElement ? "Exit full screen" : "Enter full screen");
  });

  mp.subscribe(next => {
    gameState = next;
    render();
  });
  mp.setSessionEndedHandler(message => {
    if (/left the game|destroyed|chose not to continue/i.test(message)) {
      view = "home";
    } else {
      view = "ended";
      $("endedMessage").textContent = message || "You can create a new game or join another one.";
    }
    render();
  });

  // A shared invitation contains only the public six-digit session ID, never a token.
  if (/^\d{6}$/.test(sessionFromUrl)) {
    $("sessionCode").value = sessionFromUrl;
    view = "join";
  }

  render();
  const saved = storage.load();
  if (saved.warning) setLocalNotice(saved.warning);
  mp.resumeSaved().then(resumed => {
    if (!resumed && /^\d{6}$/.test(sessionFromUrl)) showView("join");
    else if (!resumed) render();
  }).catch(error => setLocalNotice(error.message));
})();
