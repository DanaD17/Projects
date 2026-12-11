const NOTICE_KEY = "ai-interviewer.welcome-seen";

if (sessionStorage.getItem(NOTICE_KEY) !== "yes") {
  const notice = document.createElement("dialog");
  notice.className = "welcome-notice";
  notice.setAttribute("aria-labelledby", "welcome-notice-title");
  notice.setAttribute("aria-describedby", "welcome-notice-purpose welcome-notice-data welcome-notice-sensitive");
  notice.innerHTML = `
    <h2 id="welcome-notice-title">Welcome to Mini AI Interviewer</h2>
    <p id="welcome-notice-purpose">
      Choose a topic, answer four questions from Claude, and receive a short report based on your answers.
    </p>
    <p id="welcome-notice-data">
      Your topic and chat messages are sent to Claude. Accepted answers and the final report are saved
      as a JSON file on the machine running this app.
    </p>
    <p id="welcome-notice-sensitive" class="welcome-notice-callout">
      <strong>Keep sensitive information out of your answers.</strong>
      Avoid personal details, passwords, API keys, and confidential work or client information.
    </p>
    <form method="dialog">
      <button class="primary" type="submit" autofocus>Continue</button>
    </form>
  `;
  notice.addEventListener("close", () => {
    sessionStorage.setItem(NOTICE_KEY, "yes");
    notice.remove();
  }, { once: true });

  document.body.append(notice);
  notice.showModal();
}
