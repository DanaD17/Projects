(() => {
  const initialVersion = document.currentScript?.getAttribute("data-version");
  if (!initialVersion) return;

  async function checkForChanges() {
    try {
      const response = await fetch("/__dev/version");
      if (response.ok) {
        const { version } = await response.json() as { version: string };
        if (version !== initialVersion && !document.querySelector("#interview-status:not([hidden])")) {
          window.location.reload();
          return;
        }
      }
    } catch {
      // The development server may be restarting.
    }
    window.setTimeout(checkForChanges, 750);
  }

  window.setTimeout(checkForChanges, 750);
})();
