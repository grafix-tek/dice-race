(() => {
  "use strict";

  const BASE_URL = "https://dice-race-api.grafixtek001.workers.dev";

  class ApiError extends Error {
    constructor(status, payload) {
      super(payload?.message || `The game service returned HTTP ${status}.`);
      this.name = "ApiError";
      this.status = status;
      this.code = payload?.error || "request_failed";
      this.payload = payload || {};
    }
  }

  async function request(path, options = {}) {
    // Fail closed before constructing or dispatching any network request.
    if (window.DREnvironment?.canUseProductionBackend !== true) {
      throw new ApiError(403, { error: "production_backend_blocked",
        message: window.DREnvironment?.blockedMessage || "Production backend access is blocked on this origin." });
    }
    const headers = new Headers();
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeout || 12000);
    try {
      const response = await fetch(`${BASE_URL}${path}`, {
        method: options.method || "GET",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: "no-store",
        signal: controller.signal
      });
      let payload = {};
      try { payload = await response.json(); } catch {}
      if (!response.ok) throw new ApiError(response.status, payload);
      return { ...payload, httpStatus: response.status };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error.name === "AbortError") throw new Error("The request timed out. Check your connection and try again.");
      throw new Error("Could not reach the Dice Race game service. Check your connection and try again.");
    } finally {
      clearTimeout(timeout);
    }
  }

  const get = (sessionId, token) => request(`/api/sessions/${sessionId}`, { token });
  const post = (sessionId, action, token, body = {}) =>
    request(`/api/sessions/${sessionId}/${action}`, { method: "POST", token, body });
  const create = playerName => request("/api/sessions", { method: "POST", body: { playerName } });
  const join = (sessionId, playerName) =>
    request(`/api/sessions/${sessionId}/join`, { method: "POST", body: { playerName } });
  const reconnect = (sessionId, playerToken) =>
    request(`/api/sessions/${sessionId}/reconnect`, { method: "POST", body: { playerToken } });
  const health = () => request("/api/health");

  window.DRApi = Object.freeze({ BASE_URL, ApiError, request, get, post, create, join, reconnect, health });
})();
