(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const mp = window.DRMultiplayer;
  const storage = window.DRStorage;
  const sound = window.DRSound;
  const screenIds = [
    "homeScreen", "createScreen", "joinScreen", "lobbyScreen",
    "playingScreen", "finishedScreen", "transferScreen", "endedScreen"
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
  let wakeLock = null;
  let lastLeaderboardGameId = null;
  let lastLeaderboardCycle = null;
  let lastLeaderboardGate = null;
  let tieConfirmationCycle = null;
  let tieConfirmationRevision = null;
  let countdownSnapshot = null;
  let countdownLocalDeadline = 0;
  let displayedCountdown = null;
  let lastPlayingSnapshot = null;
  let lastFinishedGameId = null;
  let lastTickKey = null;
  let lowestTick = Infinity;
  let aboutRequest = 0;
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
    return Boolean(me ? me.isCreator : gameState.player?.isCreator);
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
    // Lobby announcements are not relevant once the game has started.
    // Preserve actual errors and subsequent gameplay notices.
    const lobbyNotice = gameState.notice === "Game created. Invite your players." ||
      gameState.notice === "You're in. Waiting for the creator to start.";
    const notice = lobbyNotice && gameState.session?.phase !== "lobby" ? "" : gameState.notice;
    $("appNotice").textContent = gameState.error || notice || localNotice || "";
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
      if (player.currentRound) tags.push(`Level ${player.currentRound}`);
      meta.textContent = tags.join(" · ");
      nameWrap.append(name, meta);
      identity.append(avatar, nameWrap);
      li.append(identity);

      const right = document.createElement("div");
      right.className = "player-badges";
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
      ? (players.length < 2 ? "At least 2 players to start" : "You're the creator. Start when everyone has joined.")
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

  function renderLeaderboard(session) {
    const players = [...(session.players || [])].sort((a, b) =>
      Number(b.previewRound || b.currentRound) - Number(a.previewRound || a.currentRound)
    );
    const list = $("leaderboardList");
    const gate = roundGate(session);
    const readyPhase = gate === "ready";
    $("leaderboardDetails").classList.toggle("readiness-mode", readyPhase);
    $("leaderboardTitle").textContent = readyPhase ? `Ready for Round ${session.cycle}` : "Leaderboard";
    const scrollTop = list.scrollTop;
    list.replaceChildren();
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
      name.textContent = `${player.name || "Player"}${player.id === gameState.player?.id ? " (You)" : ""}`;
      const meta = document.createElement("div");
      meta.className = "player-meta";
      meta.textContent = `${player.isCreator ? "Creator · " : ""}Level ${player.previewRound || player.currentRound} of 31`;
      nameWrap.append(name, meta);
      identity.append(avatar, nameWrap);
      li.append(identity);

      const right = document.createElement("div");
      right.className = "player-badges";
      if (readyPhase) right.append(makeBadge(player.ready ? "✓ READY" : "○ NOT READY", player.ready ? "good" : "not-ready"));
      else if (gate === "countdown") right.append(makeBadge("Starting", "wait"));
      else if (player.done) right.append(makeBadge("Done", "good"));
      else if (player.tie) right.append(makeBadge("Tie submitted", "wait"));
      else right.append(makeBadge("Playing"));
      li.append(right);
      list.append(li);
    }
    $("leaderboardCount").textContent = readyPhase ? `${players.filter(player => player.ready).length} of ${players.length} ready` : `${players.length} players`;
    // Preserve manual choice; only round boundaries close the list.
    list.scrollTop = scrollTop;
  }

  function playEffect(kind) {
    const layer = $("gameEffects");
    layer.querySelector(`.effect-${kind}`)?.remove();
    const effect = document.createElement("div");
    effect.className = `game-effect effect-${kind}`;
    if (kind === "round") {
      const outline = document.createElement("div");
      outline.className = "round-glow";
      const stamp = document.createElement("div");
      stamp.className = "round-stamp";
      stamp.textContent = `NEW ROUND ${gameState.session.cycle}`;
      // Keep the gold announcement in the status area above the dice, even
      // on a short screen. Only the blue perimeter glow spans the viewport.
      const status = $("playingScreen").querySelector(".game-status").getBoundingClientRect();
      const board = $("diceBoard").getBoundingClientRect();
      const top = Math.max(0, status.top);
      const bottom = Math.min(innerHeight, status.bottom, board.top - 4);
      if (bottom - top >= 42) {
        stamp.style.setProperty("--stamp-y", `${(top + bottom) / 2}px`);
        stamp.style.setProperty("--stamp-size", `${Math.min(36, (bottom - top) / 3.4, status.width / 10)}px`);
        effect.append(outline, stamp);
      } else {
        effect.append(outline);
      }
    } else {
      const rect = $("levelNumber").getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      effect.style.setProperty("--origin-x", `${x}px`);
      effect.style.setProperty("--origin-y", `${y}px`);
      const core = document.createElement("div");
      core.className = "level-burst-core";
      effect.append(core);
      const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      for (let i = 0; i < 14; i++) {
        const ray = document.createElement("i");
        ray.className = "level-ray";
        ray.style.setProperty("--angle", `${i * 360 / 14 + 7}deg`);
        ray.style.setProperty("--distance", `${reach * (0.65 + (i % 4) * 0.12)}px`);
        effect.append(ray);
      }
      for (let i = 0; i < 34; i++) {
        const spark = document.createElement("i");
        spark.className = "level-spark";
        spark.textContent = i % 3 === 0 ? "✦" : "·";
        const angle = i * 2.39996323;
        const distance = reach * (0.26 + (i % 9) * 0.09);
        spark.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
        spark.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);
        spark.style.setProperty("--size", `${10 + (i % 5) * 4}px`);
        spark.style.setProperty("--delay", `${(i % 6) * 22}ms`);
        effect.append(spark);
      }
    }
    layer.append(effect);
    setTimeout(() => effect.remove(), 2400);
  }

  function countdownSeconds(session) {
    if (session.roundGate !== "countdown" || !Number.isFinite(session.countdownEndsAt) || !Number.isFinite(session.serverTime)) return 0;
    if (countdownSnapshot !== session) {
      countdownSnapshot = session;
      // Anchor server-relative time to a monotonic local clock; local wall-clock
      // skew does not cause early starts. Network delay is conservative.
      countdownLocalDeadline = performance.now() + Math.max(0, session.countdownEndsAt - session.serverTime);
    }
    return Math.max(0, Math.ceil((countdownLocalDeadline - performance.now()) / 1000));
  }

  function roundGate(session) {
    if (session.roundGate === "ready") return "ready";
    return countdownSeconds(session) > 0 ? "countdown" : "open";
  }

  function renderPlaying(session) {
    const me = meFromSnapshot();
    if (!me) return;
    const gate = roundGate(session);
    if (lastLeaderboardGameId !== session.gameId || lastLeaderboardCycle !== session.cycle ||
        (gate === "open" && lastLeaderboardGate !== "open")) {
      $("leaderboardDetails").open = false;
      $("leaderboardList").scrollTop = 0;
      lastLeaderboardGameId = session.gameId;
      lastLeaderboardCycle = session.cycle;
    }
    lastLeaderboardGate = gate;

    const players = session.players || [];
    const seconds = countdownSeconds(session);
    const doneCount = players.filter(player => player.done).length;
    const readyCount = players.filter(player => player.ready).length;
    const requiredDone = Math.max(1, players.length - 1);
    const moreNeeded = Math.max(0, requiredDone - doneCount);
    const unfinished = players.filter(player => !player.done);
    const finalRoundPending = unfinished.some(player => Number(player.currentRound) === 31);
    const tieAvailable = gate === "open" && unfinished.length === 2 && !finalRoundPending && !me.done && !me.tie;
    const displayRound = Number(me.previewRound || me.currentRound);
    const displayDice = me.done ? (me.previewDiceValues || me.diceValues) : me.diceValues;

    $("levelNumber").textContent = String(displayRound);
    $("groupRoundNumber").textContent = String(session.cycle);
    $("playingCount").textContent = `${players.length} players`;
    $("myPlayerName").textContent = me.name;
    $("roundProgress").style.width = `${Math.max(0, Math.min(100, (displayRound / 31) * 100))}%`;
    $("doneSummary").hidden = false;
    const notReady = gate === "ready" ? players.filter(player => !player.ready) : [];
    $("notReadyYet").hidden = notReady.length === 0;
    $("notReadyNames").textContent = notReady.map(player => player.name || "Player").join(", ");
    if (gate === "ready") {
      $("myRoundStatus").textContent = session.cycle === 1 ? "Preparing the first round" : "Previous round complete · Prepare your dice";
      $("doneSummary").textContent = `${readyCount} of ${players.length} players ready`;
      $("doneSummary").hidden = notReady.length > 0;
    } else if (gate === "countdown") {
      $("myRoundStatus").textContent = "Get your dice ready";
      $("doneSummary").textContent = `Round ${session.cycle} starts in ${seconds}`;
    } else if (me.done) {
      $("myRoundStatus").textContent = "Next level preview · Your advancement is recorded";
      $("doneSummary").textContent = `Waiting for ${moreNeeded} more ${moreNeeded === 1 ? "player" : "players"}`;
    } else if (me.tie) {
      $("myRoundStatus").textContent = "Tie submitted. Waiting for the other player.";
      $("doneSummary").hidden = true;
    } else if (players.some(player => player.tie && player.id !== me.id)) {
      const tiePlayer = players.find(player => player.tie && player.id !== me.id);
      $("myRoundStatus").textContent = "";
      $("doneSummary").textContent = `${tiePlayer.name} submitted Tie. Press Done to choose Done or Tie.`;
    } else {
      $("myRoundStatus").textContent = "";
      $("doneSummary").textContent = `${doneCount} of ${players.length} players done · ${moreNeeded} more needed`;
    }
    renderDice(displayDice, displayRound);
    renderLeaderboard(session);

    const next = { gameId: session.gameId, playerId: me.id, cycle: Number(session.cycle), level: displayRound, gate, seconds, ready: Boolean(me.ready), tie: Boolean(me.tie) };
    const previous = lastPlayingSnapshot;
    lastPlayingSnapshot = next;
    if (previous && previous.gameId === next.gameId && previous.playerId === next.playerId) {
      if (next.level > previous.level) { playEffect("level"); sound.play("level"); }
      if (next.cycle < previous.cycle) $("gameEffects").replaceChildren();
      if (gate === "open" && (next.cycle > previous.cycle || (next.cycle === previous.cycle && previous.gate !== "open"))) { playEffect("round"); sound.play("round"); }
    } else {
      $("gameEffects").replaceChildren();
    }
    if (gate === "countdown") {
      const key = `${session.gameId}:${session.cycle}:${session.roundRevision ?? 0}:${session.countdownEndsAt}`;
      if (lastTickKey !== key) { lastTickKey = key; lowestTick = Infinity; }
      if (seconds < lowestTick) { lowestTick = seconds; sound.play("tick"); }
    }

    const done = $("doneButton");
    let actionState, label, disabled;
    if (gate === "ready") {
      actionState = me.ready || gameState.busy ? "waiting" : "ready";
      label = me.ready ? `WAITING · ${readyCount}/${players.length} READY` : gameState.busy ? "WAITING" : "READY";
      disabled = gameState.busy || me.ready;
    } else if (gate === "countdown") {
      actionState = "countdown";
      label = `STARTING IN ${seconds}`;
      disabled = true;
    } else if (me.done || me.tie || gameState.busy) {
      actionState = "waiting";
      label = me.tie ? "WAITING FOR TIE" : me.done ? "WAITING FOR PLAYERS" : "WAITING";
      disabled = true;
    } else {
      actionState = "done";
      label = "DONE";
      disabled = false;
    }
    done.dataset.actionState = actionState;
    done.disabled = disabled;
    done.textContent = label;
    $("tieButton").disabled = gameState.busy || !tieAvailable;
    $("tieButton").textContent = "TIE";
    $("tieButton").setAttribute("aria-hidden", String(!tieAvailable));
    $("tieButton").tabIndex = tieAvailable ? 0 : -1;
    $("roundActionRow").classList.toggle("tie-active", tieAvailable);
    $("tieHelp").textContent = gate === "ready"
      ? "Everyone must be ready before the countdown begins."
      : gate === "countdown" ? "Wait for the countdown to finish before rolling."
      : tieAvailable ? "Only the final two unfinished players can declare a tie. Both must choose Tie."
      : unfinished.length === 2 && finalRoundPending ? "Tie is unavailable for the final winning level. The first Done accepted wins."
      : me.done ? "Your next combination is ready to preview."
      : "The first players to finish advance. One player repeats their level.";
    const overlay = $("countdownOverlay");
    overlay.hidden = gate !== "countdown";
    overlay.textContent = gate === "countdown" ? String(seconds) : "";
    displayedCountdown = gate === "countdown" ? seconds : null;
  }

  function renderProgressAdjustments() {
    const list = $("adjustProgressList");
    if (!list || $("adjustProgressOverlay").hidden) return;
    list.replaceChildren();
    const players = gameState.session?.players || [];
    for (const player of players) {
      const li = document.createElement("li");
      const identity = document.createElement("div");
      identity.className = "player-identity";
      const nameWrap = document.createElement("div");
      const name = document.createElement("div");
      name.className = "player-name";
      name.textContent = `${player.name}${player.id === gameState.player?.id ? " (You)" : ""}`;
      const meta = document.createElement("div");
      meta.className = "player-meta";
      meta.textContent = `Level ${player.previewRound || player.currentRound} of 31${player.done ? " · Done submitted" : player.tie ? " · Tie submitted" : ""}`;
      nameWrap.append(name, meta);
      identity.append(nameWrap);
      li.append(identity);
      const controls = document.createElement("div");
      controls.className = "progress-controls";
      const minus = document.createElement("button");
      minus.type = "button";
      minus.className = "progress-step";
      minus.textContent = "−";
      minus.setAttribute("aria-label", `Move ${player.name} back one level`);
      const effectiveRound = Number(player.previewRound || player.currentRound);
      minus.disabled = gameState.busy || effectiveRound <= 1;
      minus.addEventListener("click", () => adjustPlayerProgress(player, -1));
      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "progress-step";
      plus.textContent = "+";
      plus.setAttribute("aria-label", `Advance ${player.name} one level`);
      plus.disabled = gameState.busy || effectiveRound >= 31;
      plus.addEventListener("click", () => adjustPlayerProgress(player, 1));
      controls.append(minus, plus);
      if (player.undoDone) {
        const undo = document.createElement("button");
        undo.type = "button";
        undo.className = "undo-done-button";
        undo.textContent = player.undoDone === "previous" ? "Undo last Done" : "Undo Done";
        undo.disabled = gameState.busy;
        undo.setAttribute("aria-label", `${undo.textContent} for ${player.name}`);
        undo.addEventListener("click", () => undoDone(player));
        controls.append(undo);
      }
      if (isCreator() && player.id !== gameState.player?.id) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-player admin-remove-player";
        remove.textContent = "Remove Player";
        remove.setAttribute("aria-label", `Remove ${player.name}`);
        remove.disabled = gameState.busy;
        remove.addEventListener("click", () => removePlayer(player));
        controls.append(remove);
      }
      li.append(controls);
      list.append(li);
    }
  }

  async function adjustPlayerProgress(player, direction) {
    try {
      await mp.adjustPlayerProgress(player.id, direction);
      setLocalNotice(`${player.name}'s progress was adjusted.`);
    } catch (error) {
      setLocalNotice(error.message);
    }
  }

  async function undoDone(player) {
    if (player.undoDone === "previous" && !confirm(`Undo ${player.name}'s Done and reopen the previous round for everyone? Other valid Done submissions are kept.`)) return;
    try {
      const result = await mp.undoDone(player.id, player.undoDone);
      setLocalNotice(result.reopened ? `Previous round reopened. ${player.name}'s Done was undone.` : `${player.name}'s Done was undone.`);
    } catch (error) {
      setLocalNotice(error.message);
    }
  }

  function openTieConfirmation(playerName) {
    $("tieConfirmMessage").textContent = `${playerName || "The other remaining player"} submitted Tie. Did you mean Done or Tie?`;
    tieConfirmationCycle = gameState.session?.cycle ?? null;
    tieConfirmationRevision = gameState.session?.roundRevision ?? 0;
    $("tieConfirmOverlay").hidden = false;
    $("tieConfirmDoneButton").focus();
  }

  function closeTieConfirmation() {
    $("tieConfirmOverlay").hidden = true;
    tieConfirmationCycle = null;
    tieConfirmationRevision = null;
  }

  function openProgressAdjustments() {
    $("adjustProgressOverlay").hidden = false;
    renderProgressAdjustments();
    $("closeAdjustProgressButton").focus();
  }

  function closeProgressAdjustments() {
    $("adjustProgressOverlay").hidden = true;
  }

  function renderFinished(session) {
    const incomplete = session.completionType === "incomplete";
    const winner = session.winner || {};
    $("finishedEyebrow").textContent = incomplete ? "INCOMPLETE GAME" : "GAME COMPLETE";
    $("finishedHeading").textContent = incomplete ? "Incomplete winner" : "We have a winner!";
    $("winnerName").textContent = winner.name || "Winner";
    $("winnerDetail").textContent = incomplete
      ? `The game ended at level ${winner.round || "?"}.`
      : "First player to complete all 31 levels.";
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


  function updateHeader() {
    const phase = gameState.session?.phase;
    const active = activeSession() && ["lobby", "playing"].includes(phase);
    $("leaveGameButton").hidden = !active;
    $("leaveGameButton").disabled = gameState.busy;
    $("leaveGameButton").textContent = gameState.busy ? "Please wait…" : "Leave Game";
    $("menuReturnButton").hidden = !activeSession();
    $("menuHomeButton").hidden = activeSession();
    $("menuDestroyButton").hidden = !(activeSession() && isCreator() && ["lobby", "playing"].includes(phase));
    $("menuDestroyButton").disabled = gameState.busy;
    $("menuAdjustProgressButton").hidden = !(activeSession() && isCreator() && phase === "playing");
    $("menuAdjustProgressButton").disabled = gameState.busy;
  }

  async function syncWakeLock() {
    const phase = gameState.session?.phase;
    const wanted = phase === "playing" && !document.hidden;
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
      if (gameState.session?.phase !== "playing" || document.hidden) {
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

  function fitGameplay() {
    const screen = $("playingScreen");
    const app = $("app");
    const compact = !screen.hidden && !$("leaderboardDetails").open;
    document.body.classList.toggle("fit-gameplay", compact);
    screen.style.removeProperty("zoom");
    screen.style.removeProperty("width");
    const names = $("notReadyYet");
    names.style.removeProperty("font-size");
    names.style.removeProperty("height");
    if (!names.hidden && !screen.hidden) {
      // Reuse the status space; for unusually long lists reclaim some space
      // from the flexible game layout rather than hiding names or controls.
      let font = parseFloat(getComputedStyle(names).fontSize);
      if (names.scrollHeight > names.clientHeight + 1) {
        names.style.fontSize = "12px"; font = 12;
        const maxHeight = Math.min(96, Math.max(40, innerHeight * .19));
        names.style.height = `${Math.max(40, Math.min(maxHeight, names.scrollHeight))}px`;
      }
      while (names.scrollHeight > names.clientHeight + 1 && font > 4) {
        font -= .5;
        names.style.fontSize = `${font}px`;
      }
    }
    if (!compact) return;
    const styles = getComputedStyle(app);
    const available = Math.max(1, app.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom));
    const width = app.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    const natural = screen.scrollHeight;
    if (natural > available && width > 0) {
      screen.style.width = `${width}px`;
      screen.style.zoom = String(Math.min(1, available / natural));
    }
    window.scrollTo(0, 0);
  }

  function render() {
    const current = gameState.session;
    if (current?.phase === "finished" && current.gameId !== lastFinishedGameId) {
      lastFinishedGameId = current.gameId;
      if (lastPlayingSnapshot?.gameId === current.gameId && current.completionType !== "incomplete") sound.play("winner");
    }
    if (gameState.session?.phase !== "playing") {
      lastPlayingSnapshot = null;
      lastTickKey = null;
      lowestTick = Infinity;
      $("leaderboardDetails").open = false;
      lastLeaderboardGameId = null;
      lastLeaderboardCycle = null;
      lastLeaderboardGate = null;
      $("gameEffects").replaceChildren();
      $("countdownOverlay").hidden = true;
      displayedCountdown = null;
      countdownSnapshot = null;
    }
    if (!$("tieConfirmOverlay").hidden && (gameState.session?.phase !== "playing" || gameState.session?.cycle !== tieConfirmationCycle ||
        (gameState.session?.roundRevision ?? 0) !== tieConfirmationRevision || roundGate(gameState.session) !== "open")) closeTieConfirmation();
    if ((gameState.session?.phase !== "playing" || !isCreator()) && !$("adjustProgressOverlay").hidden) closeProgressAdjustments();
    for (const id of screenIds) $(id).hidden = true;

    if (activeSession()) {
      const phase = gameState.session.phase;
      if (phase === "lobby") {
        $("lobbyScreen").hidden = false;
        renderLobby(gameState.session);
      } else if (phase === "playing") {
        $("playingScreen").hidden = false;
        renderPlaying(gameState.session);
      } else if (phase === "finished") {
        $("finishedScreen").hidden = false;
        renderFinished(gameState.session);
      } else if (phase === "transfer_pending") {
        $("transferScreen").hidden = false;
      } else {
        $("endedScreen").hidden = false;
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
    renderProgressAdjustments();
    fitGameplay();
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

  async function openAbout() {
    showMenu(false);
    const dialog = $("aboutDialog");
    const request = ++aboutRequest;
    $("backendVersion").textContent = "Checking…";
    dialog.showModal();
    try {
      const result = await window.DRApi.health();
      if (request === aboutRequest && dialog.open) {
        $("backendVersion").textContent = result.ok && typeof result.version === "string" && result.version.trim()
          ? `v${result.version}` : "Unavailable";
      }
    } catch {
      if (request === aboutRequest && dialog.open) $("backendVersion").textContent = "Unavailable";
    }
  }

  $("menuAboutButton").addEventListener("click", openAbout);
  $("closeAboutButton").addEventListener("click", () => $("aboutDialog").close());
  $("aboutDialog").addEventListener("close", () => { ++aboutRequest; $("menuButton").focus(); });
  $("menuButton").addEventListener("click", () => showMenu(true));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("appMenu").classList.contains("open")) showMenu(false);
    if (event.key === "Escape" && !$("adjustProgressOverlay").hidden) closeProgressAdjustments();
  });
  $("closeMenuButton").addEventListener("click", () => showMenu(false));
  $("menuBackdrop").addEventListener("click", () => showMenu(false));
  $("menuReturnButton").addEventListener("click", () => showMenu(false));
  $("menuAdjustProgressButton").addEventListener("click", () => { showMenu(false); openProgressAdjustments(); });
  $("menuHomeButton").addEventListener("click", () => { showMenu(false); showView("home"); });
  $("leaderboardDetails").addEventListener("toggle", () => { fitGameplay(); });
  window.addEventListener("resize", fitGameplay);
  window.visualViewport?.addEventListener("resize", fitGameplay);
  function updateSoundButton() {
    $("menuSoundButton").textContent = `Sound: ${sound.enabled ? "On" : "Off"}`;
    $("menuSoundButton").setAttribute("aria-pressed", String(sound.enabled));
  }
  $("menuSoundButton").addEventListener("click", () => { sound.setEnabled(!sound.enabled); updateSoundButton(); if (sound.enabled) sound.play("ready"); });
  updateSoundButton();
  $("closeAdjustProgressButton").addEventListener("click", closeProgressAdjustments);
  $("adjustProgressOverlay").addEventListener("click", event => { if (event.target === $("adjustProgressOverlay")) closeProgressAdjustments(); });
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
    try {
      if ($("doneButton").disabled || gameState.busy) return;
      setLocalNotice("");
      if ($("doneButton").dataset.actionState === "ready") {
        const result = await mp.markReady();
        if (!result.duplicate) sound.play("ready");
        return;
      }
      if ($("doneButton").dataset.actionState !== "done") return;
      const result = await mp.markDone();
      if (result.lateSubmission) setLocalNotice(result.message);
      if (result.tieConfirmationRequired && gameState.session?.cycle === result.session?.cycle && gameState.session?.roundRevision === result.session?.roundRevision && roundGate(gameState.session) === "open") openTieConfirmation(result.pendingTiePlayerName);
    } catch (error) { setLocalNotice(error.message); }
  });
  $("tieButton").addEventListener("click", async () => {
    try {
      if ($("tieButton").disabled || gameState.busy || roundGate(gameState.session) !== "open") return;
      setLocalNotice("");
      const result = await mp.markTie();
      if (!result.duplicate && !result.lateSubmission) sound.play("tie");
      if (result.lateSubmission) setLocalNotice(result.message);
    } catch (error) { setLocalNotice(error.message); }
  });
  $("tieConfirmDoneButton").addEventListener("click", async () => {
    try {
      closeTieConfirmation(); setLocalNotice("");
      const result = await mp.markDone({confirmTieConflict:true});
      if (result.lateSubmission) setLocalNotice(result.message);
    } catch (error) { setLocalNotice(error.message); }
  });
  $("tieConfirmTieButton").addEventListener("click", async () => {
    try {
      closeTieConfirmation(); setLocalNotice("");
      const result = await mp.markTie();
      if (!result.duplicate && !result.lateSubmission) sound.play("tie");
      if (result.lateSubmission) setLocalNotice(result.message);
    } catch (error) { setLocalNotice(error.message); }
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

  // Update both countdown displays from the same absolute server deadline.
  // No extra API requests are made by this UI timer.
  setInterval(() => {
    const session = gameState.session;
    if (session?.phase !== "playing" || displayedCountdown === null) return;
    if (countdownSeconds(session) !== displayedCountdown) render();
  }, 100);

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
