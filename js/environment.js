(() => {
  "use strict";

  // Only the canonical live website may contact the production backend.
  // Development, deployment-specific URLs, local files and unknown origins
  // fail closed. The Development Environment must never fall back to the live API.
  const productionOrigin = "https://dicerace.grafixtek.com";
  const canUseProductionBackend = window.location.origin === productionOrigin;
  const blockedMessage = "Development Environment: production backend isolated. Local multiplayer play is active.";

  Object.defineProperty(window, "DREnvironment", {
    value: Object.freeze({ productionOrigin, canUseProductionBackend, blockedMessage }),
    writable: false,
    configurable: false
  });
})();
