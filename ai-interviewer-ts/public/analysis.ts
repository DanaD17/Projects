type ChartRow = { label: string; count: number };

type Analysis = {
  topics: string[];
  count: number;
  themes: ChartRow[];
  sentiment: ChartRow[];
  keywords: ChartRow[];
};

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const filter = element<HTMLSelectElement>("topic-filter");
let analysisRequest = 0;

function text(value: string, tag: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function panelWithCaption(title: string, description: string) {
  const panel = document.createElement("section");
  panel.className = "chart";

  const caption = text(description, "p");
  caption.className = "note chart-description";
  panel.append(text(title, "h2"), caption);

  return panel;
}

function rowList(rows: ChartRow[], max: number) {
  const list = document.createElement("ul");

  for (const { label, count } of rows) {
    const row = document.createElement("li");
    const bar = document.createElement("meter");
    bar.min = 0;
    bar.max = max;
    bar.value = count;
    bar.setAttribute("aria-label", `${label}: ${count} interviews`);

    row.append(text(label, "span"), text(String(count), "strong"), bar);
    list.append(row);
  }

  return list;
}

function chart(title: string, description: string, rows: ChartRow[]) {
  const panel = panelWithCaption(title, description);

  if (!rows.length) {
    panel.append(text("No data in the selected reports.", "p"));
    return panel;
  }

  const max = Math.max(1, ...rows.map(({ count }) => count));
  panel.append(rowList(rows, max));
  return panel;
}

function sentimentGuide() {
  const guide = document.createElement("details");
  guide.className = "sentiment-guide";

  const definitions = document.createElement("dl");
  const labels = [
    ["Positive", "The participant mostly expressed approval or described benefits."],
    ["Mixed", "The participant expressed both positive and negative views."],
    ["Neutral", "The participant described the experience without a clear reaction or preference."],
    ["Negative", "The participant mostly expressed concerns or described drawbacks."],
    ["Unclear", "The answers contain too little evidence to identify a sentiment."],
  ];

  for (const [label, definition] of labels) {
    definitions.append(text(label, "dt"), text(definition, "dd"));
  }

  guide.append(text("What the sentiment labels mean", "summary"), definitions);
  return guide;
}

async function renderAnalysis() {
  const currentRequest = ++analysisRequest;
  const topic = filter.value;
  const status = element("analysis-status");
  const alert = element("analysis-error");
  const charts = element("charts");

  status.textContent = "Reading saved reports.";
  alert.hidden = true;

  try {
    const response = await fetch(
      `/api/analysis${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`,
    );
    const data = await response.json() as Analysis & { error?: string };

    if (!response.ok) {
      throw new Error(data.error ?? "The analysis could not load.");
    }
    if (currentRequest !== analysisRequest) return;

    filter.replaceChildren(
      new Option("All topics", ""),
      ...data.topics.map((value) => new Option(value, value)),
    );
    filter.value = topic;
    element("filter").hidden = data.topics.length < 2;

    status.textContent = data.count
      ? `${data.count} completed ${data.count === 1 ? "interview" : "interviews"} — Each label is counted once per interview.`
      : "Complete an interview to see its report in the charts.";

    if (data.count) {
      const sentiment = chart(
        "Sentiment",
        "How participants felt about the topic, based on the label in each report.",
        data.sentiment,
      );
      sentiment.append(sentimentGuide());

      const keywords = chart(
        "Keyword categories",
        "How many interviews mention at least one phrase in each category.",
        data.keywords,
      );

      charts.replaceChildren(
        chart("Themes", "How many interviews mention each broader idea.", data.themes),
        sentiment,
        keywords,
      );
    } else {
      charts.replaceChildren();
    }
  } catch (failure) {
    if (currentRequest !== analysisRequest) return;

    status.textContent = "";
    charts.replaceChildren();
    alert.hidden = false;
    alert.textContent = failure instanceof Error
      ? failure.message
      : "The analysis could not load.";
  }
}

filter.addEventListener("change", () => void renderAnalysis());

window.addEventListener("pageshow", (event) => {
  if (event.persisted) void renderAnalysis();
});

void renderAnalysis();