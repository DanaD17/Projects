type ChatMessage = { role: "assistant" | "user"; text: string };
type Session = {
  id: string;
  topic: string;
  answered: number;
  total: number;
  messages: ChatMessage[];
  summary: string | null;
  error: string | null;
  canRetry: boolean;
  canAnswer: boolean;
  revision: number;
};
function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const setup = element<HTMLFormElement>("setup");
const composer = element<HTMLFormElement>("composer");
const messageInput = element<HTMLTextAreaElement>("message");
const newInterview = element<HTMLButtonElement>("new-interview");
const newInterviewAfterReport = element<HTMLButtonElement>("new-interview-after-report");
const retry = element<HTMLButtonElement>("retry");
const SESSION_KEY = "ai-interviewer.session";
let session: Session | null = null;
let pendingMessage = "";
let displayedSummary: string | null = null;
let busy = "";
let error = "";

function text(value: string, tag: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function renderReport(report: HTMLElement, summary: string) {
  report.replaceChildren(text("Interview report", "h2"));
  let list: HTMLUListElement | null = null;
  for (const raw of summary.split("\n")) {
    const line = raw.trim();
    if (!line) {
      list = null;
      continue;
    }
    const heading = /^(?:#{1,6}\s+(.+)|\*\*(.+?)\*\*)$/.exec(line);
    if (heading) {
      list = null;
      report.append(text(heading[1] ?? heading[2], "h3"));
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet && !list) {
      list = document.createElement("ul");
      report.append(list);
    }
    if (bullet && list) {
      list.append(text(bullet[1].replace(/\*\*(.+?)\*\*/g, "$1"), "li"));
    } else {
      list = null;
      report.append(text(line.replace(/\*\*(.+?)\*\*/g, "$1"), "p"));
    }
  }
}

function renderMessages(messages: ChatMessage[]) {
  const log = element("messages");
  const visible: ChatMessage[] = pendingMessage
    ? [...messages, { role: "user", text: pendingMessage }]
    : messages;

  // Keep the shared prefix so that existing messages never replay the animation.
  let index = 0;
  for (const bubble of Array.from(log.children)) {
    const message = visible[index];
    if (!message || !bubble.classList.contains(message.role) || bubble.lastElementChild?.textContent !== message.text) break;
    index += 1;
  }
  while (log.children.length > index) log.lastElementChild?.remove();

  for (const { role, text: message } of visible.slice(index)) {
    const bubble = document.createElement("div");
    bubble.className = `bubble ${role}`;
    bubble.append(text(role === "assistant" ? "Interviewer" : "You", "strong"), text(message, "p"));
    log.append(bubble);
  }
}

function renderInterview() {
  element("welcome").hidden = Boolean(session);
  element("session").hidden = !session;
  const status = element("interview-status");
  status.hidden = !busy;
  status.textContent = busy;
  status.classList.toggle("sr-only", Boolean(session));
  element("typing").hidden = !session || !busy;
  const errorNote = element("interview-error");
  const message = error || session?.error || "";
  errorNote.hidden = !message;
  errorNote.textContent = message;
  retry.hidden = !session?.canRetry;
  retry.disabled = Boolean(busy);
  setup.querySelector("button")!.disabled = Boolean(busy);
  newInterview.disabled = Boolean(busy);
  newInterviewAfterReport.disabled = Boolean(busy);

  if (!session) {
    renderMessages([]);
    displayedSummary = null;
    return;
  }
  element("current-topic").textContent = session.topic;
  element("progress-label").textContent = `Answered ${session.answered} of ${session.total} questions`;
  const progress = element<HTMLProgressElement>("progress");
  progress.max = session.total;
  progress.value = session.answered;
  renderMessages(session.messages);
  const report = element("report");
  const download = element<HTMLAnchorElement>("download");
  report.hidden = !session.summary;
  element("report-actions").hidden = !session.summary;
  if (session.summary) {
    if (displayedSummary !== session.summary) renderReport(report, session.summary);
    download.href = `/api/interviews/${session.id}/download`;
  }
  displayedSummary = session.summary;
  composer.hidden = !session.canAnswer;
  composer.querySelector("button")!.disabled = Boolean(busy);
  messageInput.disabled = Boolean(busy);
}

function followConversation() {
  requestAnimationFrame(() => {
    if (element("interview-view").hidden || !session) return;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    const target = session.summary ? element("report") : session.canAnswer ? composer
      : busy ? element("typing") : element("interview-error");
    target.scrollIntoView({ behavior, block: session.summary ? "start" : "end" });
  });
}

async function updateInterview(path: string, data: object | undefined, status: string, submittedMessage = "") {
  if (busy) return;
  busy = status;
  error = "";
  pendingMessage = submittedMessage;
  const draft = submittedMessage ? messageInput.value : "";
  if (submittedMessage) messageInput.value = "";
  const previousRevision = session?.revision;
  renderInterview();
  if (submittedMessage) followConversation();
  try {
    const response = await fetch(path, data === undefined ? undefined : {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    if (response.status === 404) {
      session = null;
      sessionStorage.removeItem(SESSION_KEY);
      throw new Error("This interview has ended. You can start a new one.");
    }
    const result = await response.json() as Session;
    if (!response.ok) throw new Error(result.error ?? "The request failed.");
    session = result;
    sessionStorage.setItem(SESSION_KEY, session.id);
    if (session.revision !== previousRevision) messageInput.value = "";
  } catch (failure) {
    error = failure instanceof Error ? failure.message : "The request failed.";
  } finally {
    const nearBottom = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 160;
    busy = "";
    pendingMessage = "";
    if (draft && session?.canAnswer && session.revision === previousRevision) {
      messageInput.value = draft;
    }
    renderInterview();
    if (session?.canAnswer && !element("interview-view").hidden) messageInput.focus({ preventScroll: true });
    if (nearBottom) followConversation();
  }
}

setup.addEventListener("submit", (event) => {
  event.preventDefault();
  const topic = element<HTMLInputElement>("topic").value.trim();
  if (topic) void updateInterview("/api/interviews", { topic }, "Preparing the first question…");
});
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = messageInput.value.trim();
  if (session?.canAnswer && message) {
    void updateInterview(`/api/interviews/${session.id}/messages`, { message, revision: session.revision }, "Checking your message…", message);
  }
});
messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
});
retry.addEventListener("click", () => {
  if (session?.canRetry) void updateInterview(`/api/interviews/${session.id}/retry`, {}, "Resuming the interview…");
});
function startNewInterview() {
  session = null;
  sessionStorage.removeItem(SESSION_KEY);
  error = "";
  setup.reset();
  messageInput.value = "";
  renderInterview();
  element("topic").focus();
}

newInterview.addEventListener("click", startNewInterview);
newInterviewAfterReport.addEventListener("click", startNewInterview);

function restoreInterview() {
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) {
    void updateInterview(`/api/interviews/${encodeURIComponent(id)}`, undefined, "Restoring your interview…");
  } else if (session) {
    session = null;
    error = "";
    renderInterview();
  }
}

window.addEventListener("pageshow", (event) => {
  if (event.persisted) restoreInterview();
});
restoreInterview();
