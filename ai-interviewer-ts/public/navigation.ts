const sidebar = document.querySelector<HTMLDetailsElement>(".sidebar-disclosure");
const SIDEBAR_KEY = "ai-interviewer.sidebar";

if (sidebar) {
  function restoreSidebar(disclosure: HTMLDetailsElement) {
    const preference = sessionStorage.getItem(SIDEBAR_KEY);
    disclosure.open = preference === null
      ? matchMedia("(min-width: 701px)").matches
      : preference === "expanded";
  }

  restoreSidebar(sidebar);
  sidebar.addEventListener("toggle", () => {
    sessionStorage.setItem(SIDEBAR_KEY, sidebar.open ? "expanded" : "collapsed");
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) restoreSidebar(sidebar);
  });
}
