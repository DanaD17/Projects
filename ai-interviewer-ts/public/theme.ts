(() => {
  const key = "ai-interviewer.theme";
  const root = document.documentElement;
  const savedTheme = () => localStorage.getItem(key) === "night" ? "night" : "day";
  root.dataset.theme = savedTheme();

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector<HTMLButtonElement>("#theme-toggle");
    const icon = button?.querySelector(".theme-icon");
    const label = button?.querySelector(".theme-label");
    if (!button || !icon || !label) return;

    const showTheme = (theme: "day" | "night") => {
      root.dataset.theme = theme;
      const next = theme === "night" ? "day" : "night";
      icon.textContent = next === "night" ? "☾" : "☀";
      label.textContent = next === "night" ? "Night mode" : "Day mode";
      const action = `Switch to ${next} mode`;
      button.setAttribute("aria-label", action);
      button.title = action;
    };

    showTheme(savedTheme());
    button.addEventListener("click", () => {
      const next = root.dataset.theme === "night" ? "day" : "night";
      localStorage.setItem(key, next);
      showTheme(next);
    });
    window.addEventListener("storage", (event) => {
      if (event.key === key || event.key === null) showTheme(savedTheme());
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) showTheme(savedTheme());
    });
  });
})();
