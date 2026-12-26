(() => {
  "use strict";

  // Only the canonical live website may contact the production backend.
  // Development, deployment-specific URLs, local files and unknown origins
  // fail closed. A future simulator must never fall back to the live API.
  const productionOrigin = "https://dicerace.grafixtek.com";
  const canUseProductionBackend = window.location.origin === productionOrigin;
  const blockedMessage = "Development mode: production backend isolated. Multiplayer simulator not installed yet.";

  Object.defineProperty(window, "DREnvironment", {
    value: Object.freeze({ productionOrigin, canUseProductionBackend, blockedMessage }),
    writable: false,
    configurable: false
  });
})();
