(() => {
  "use strict";

  const KEY = "dice-race";
  const LEGACY_KEY = "dice-race:v1";
  const SCHEMA_VERSION = 1;
  const API_BASE = "https://dice-race-api.grafixtek001.workers.dev";
  const palette = Object.freeze([
    ["White", "#ffffff"], ["Gray", "#b0b0b0"], ["Blue", "#75b9f0"], ["Gold", "#f4c45c"],
    ["Green", "#85d5a3"], ["Purple", "#ba9be8"], ["Coral", "#f29b83"], ["Teal", "#70d1c5"],
    ["Pink", "#f5a5c5"], ["Red", "#e87b7b"], ["Peach", "#e8b480"], ["Lime", "#b4c879"]
  ]);
  const defaultPrimary = "#75b9f0";
  const defaultSecondary = "#f4c45c";
  const validColors = new Set(palette.map(([, color]) => color));

  function defaults() {
    return {
      schemaVersion: SCHEMA_VERSION,
      round: 1,
      started: false,
      remember: true,
      primaryColor: defaultPrimary,
      secondaryColor: defaultSecondary,
      managed: null,
      pendingReplay: null
    };
  }

  function parse(raw) {
    if (raw === null) return null;
    try {
      const value = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      if (value.schemaVersion !== undefined && value.schemaVersion !== SCHEMA_VERSION) return null;
      if (typeof value.remember !== "boolean") return null;
      if (value.remember !== false &&
          (!Number.isInteger(value.round) || value.round < 1 || value.round > 32 ||
           typeof value.started !== "boolean")) return null;
      return value;
    } catch {
      return null;
    }
  }

  function normalize(value) {
    const result = { ...defaults(), ...(value && typeof value === "object" ? value : {}) };
    result.schemaVersion = SCHEMA_VERSION;
    result.remember = result.remember !== false;
    if (!result.remember || !Number.isInteger(result.round) || result.round < 1 || result.round > 32) {
      result.round = 1;
      result.started = false;
    } else {
      result.started = result.started === true;
    }
    if (!validColors.has(result.primaryColor)) result.primaryColor = defaultPrimary;
    if (!validColors.has(result.secondaryColor)) result.secondaryColor = defaultSecondary;
    if (result.primaryColor === result.secondaryColor) result.secondaryColor = defaultSecondary;
    if (!result.managed || typeof result.managed !== "object" ||
        !/^\d{6}$/.test(String(result.managed.sessionId || "")) ||
        !/^[a-f0-9]{64}$/i.test(String(result.managed.playerToken || ""))) {
      result.managed = null;
    } else {
      result.managed = {
        sessionId: String(result.managed.sessionId),
        playerToken: String(result.managed.playerToken)
      };
    }
    if (!result.pendingReplay || typeof result.pendingReplay !== "object") {
      result.pendingReplay = null;
    }
    return result;
  }

  function readRaw(key = KEY) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function appKeys() {
    try {
      return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
        .filter(key => key === KEY || (key && key.startsWith(KEY + ":")));
    } catch {
      return [];
    }
  }

  function writeVerified(value) {
    const rawCurrent = readRaw(KEY);
    const current = parse(rawCurrent);
    if (rawCurrent !== null && !current) throw new Error("Unknown saved Dice Race storage schema.");
    const merged = normalize({ ...(current || {}), ...value });
    const raw = JSON.stringify(merged);
    localStorage.setItem(KEY, raw);
    if (localStorage.getItem(KEY) !== raw) throw new Error("Dice Race storage verification failed.");
    return merged;
  }

  function removeLegacyKeys() {
    for (const key of appKeys()) {
      if (key !== KEY) {
        localStorage.removeItem(key);
        if (localStorage.getItem(key) !== null) throw new Error("Legacy storage cleanup failed.");
      }
    }
  }

  function load() {
    try {
      const currentRaw = readRaw(KEY);
      const legacyRaw = readRaw(LEGACY_KEY);
      const current = parse(currentRaw);
      const legacy = parse(legacyRaw);

      if (currentRaw !== null && !current) {
        return { ...defaults(), warning: "Saved Dice Race data uses an unknown format and was not overwritten." };
      }

      if (current) {
        if (appKeys().some(key => key !== KEY)) {
          try {
            writeVerified(current);
            removeLegacyKeys();
          } catch {
            return { ...normalize(current), warning: "Older saved data could not be cleaned up. Your current data is still available." };
          }
        }
        return normalize(current);
      }

      if (legacy) {
        try {
          const migrated = writeVerified(legacy);
          removeLegacyKeys();
          return migrated;
        } catch {
          return { ...normalize(legacy), warning: "Storage migration could not finish. Your older saved progress has been retained." };
        }
      }

      const result = defaults();
      if (legacyRaw !== null) result.warning = "Older saved Dice Race data could not be read.";
      return result;
    } catch {
      return { ...defaults(), warning: "Browser storage is unavailable. Multiplayer credentials cannot be saved on this device." };
    }
  }

  function update(patch) {
    try {
      const current = load();
      if (current.warning && current.warning.includes("unknown format")) return false;
      const { warning, ...cleanCurrent } = current;
      writeVerified({ ...cleanCurrent, ...patch });
      removeLegacyKeys();
      return true;
    } catch {
      return false;
    }
  }

  function setManaged(sessionId, playerToken) {
    return update({
      managed: { sessionId: String(sessionId), playerToken: String(playerToken) },
      pendingReplay: null
    });
  }

  function setPendingReplay(value) {
    return update({ pendingReplay: value });
  }

  function clearManaged() {
    return update({ managed: null, pendingReplay: null });
  }

  async function bestEffortLeave() {
    // Local cleanup is allowed everywhere; real session cleanup is live-only.
    if (window.DREnvironment?.canUseProductionBackend !== true) return;
    const state = load();
    const managed = state.managed;
    if (!managed) return;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      await fetch(`${API_BASE}/api/sessions/${managed.sessionId}/leave`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${managed.playerToken}`
        },
        body: "{}",
        cache: "no-store",
        keepalive: true,
        signal: controller.signal
      });
      clearTimeout(timer);
    } catch {
      // Clearing local data must still work when the backend is unavailable.
    }
  }

  async function clearAll(options = {}) {
    if (options.leave !== false) await bestEffortLeave();
    try {
      for (const key of appKeys()) localStorage.removeItem(key);
      return appKeys().length === 0;
    } catch {
      return false;
    }
  }

  window.DRStorage = Object.freeze({
    key: KEY,
    legacyKey: LEGACY_KEY,
    palette,
    defaultPrimary,
    defaultSecondary,
    defaults,
    load,
    update,
    setManaged,
    setPendingReplay,
    clearManaged,
    clearAll
  });
})();
