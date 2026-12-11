import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_REPORT_DIRECTORY = fileURLToPath(
  new URL("./interviews/", import.meta.url),
);

const REPORT_HEADING = /^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*|__)?(Themes|Sentiment|Key points|What they did|What they learned|Skills demonstrated)(?:\*\*|__)?[ \t]*:?[ \t]*\r?$/gim;
const SENTIMENT_START = /^[\s*_–-]*(?:overall[ \t]+sentiment[ \t]*:[ \t]*)?(positive|mixed|neutral|negative|unclear)\b/i;
const SENTIMENT_LABELS = ["Positive", "Mixed", "Neutral", "Negative", "Unclear"];

type Rule = { label: string; pattern: RegExp };

export const THEME_RULES: Rule[] = [
  {
    label: "Verifying information before sharing or relying on it",
    pattern: /verif|fact-check|recount|rechecked|double-check/i,
  },
  {
    label: "Team review and shared responsibilities",
    pattern: /collaborat|team review|shared review|team verification|split the review|divided the review|in pairs|second (look|check)/i,
  },
  {
    label: "Tracking dependencies on others and following up",
    pattern: /dependenc|follow[- ]?up|followed up|waiting|handoff/i,
  },
  {
    label: "Using accurate and up-to-date sources",
    pattern: /source of truth|conflicting sources|outdated|snapshot|which information was current|current policy|last verified/i,
  },
  {
    label: "Being clear about what is confirmed and what remains uncertain",
    pattern: /transparen|unconfirmed|limit(?:ing|ed)? (?:the |their )?(?:conclusion|write-up)|scoping conclusions|labeled (?:them|it) as/i,
  },
  {
    label: "Turning lessons into rules, checklists, or practices",
    pattern: /checklist|defin\w* .{0,3}done|agreed to (?:check|verify|use)|now (?:verif|check|ask)|process improvement|clear cutoff/i,
  },
  {
    label: "Weighing a tool’s costs and benefits",
    pattern: /overhead|setup took|longer than (?:i )?expected|takes longer|not worth/i,
  },
  {
    label: "Planning ahead with a backup plan",
    pattern: /fallback|backup|pilot|contingency|between releases/i,
  },
];

const CATEGORY_RULES: Rule[] = [
  {
    label: "Verification and accuracy",
    pattern: /\b(?:verifying ai output|checked ticket ids|checked counts|verifies every date|measurement accuracy|verified the restored feed|checks current policies|verify any ai[- ]assisted reply)\b/i,
  },
  {
    label: "Team review",
    pattern: /\b(?:shared team review|team verification|review was split|teammate reviewed|splitting review work|assigned verifier)\b/i,
  },
  {
    label: "Dependencies and follow-up",
    pattern: /\b(?:dependencies|dependency|dependent tasks|follow(?:ed)?[- ]up|follow[- ]through on deadlines|blocking the handoff)\b/i,
  },
  {
    label: "Source and version control",
    pattern: /\b(?:conflicting sources of truth|old board|outdated policy|current policies|source notes|source data)\b/i,
  },
  {
    label: "Transparency and uncertainty",
    pattern: /\b(?:transparent reporting|transparency with audiences|unconfirmed|note on the ai['’]s role|marked as affected|limiting conclusions to the data|dating each chart)\b/i,
  },
  {
    label: "Fallback plans and process improvements",
    pattern: /\b(?:fallback planning|checklist|pre[- ]demo feed check|process improvement|lessons for tool transitions)\b/i,
  },
  {
    label: "Time savings and overhead",
    pattern: /\b(?:time savings|saved time|setup took|overhead|takes longer)\b/i,
  },
];

type ReportSections = Partial<Record<string, string>>;

export type Report = {
  file: string;
  topic: string;
  sections: ReportSections;
  text: string;
};

export type ChartRow = { label: string; count: number; files?: string[] };

export type AnalysisData = {
  themes: ChartRow[];
  sentiment: ChartRow[];
  keywords: ChartRow[];
};

export function reportSections(summary: string): ReportSections {
  const headings = [...summary.matchAll(REPORT_HEADING)];
  const sections: ReportSections = {};

  headings.forEach((heading, index) => {
    const start = (heading.index ?? 0) + heading[0].length;
    const end = headings[index + 1]?.index ?? summary.length;
    sections[heading[1].toLowerCase()] = summary.slice(start, end).trim();
  });

  return sections;
}

export function loadReports(directory = DEFAULT_REPORT_DIRECTORY): Report[] {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const reports: Report[] = [];

  for (const entry of entries.sort()) {
    if (!entry.toLowerCase().endsWith(".json")) continue;

    let record: unknown;
    try {
      const contents = readFileSync(join(directory, entry), "utf8")
        .replace(/^\uFEFF/, "");
      record = JSON.parse(contents);
    } catch {
      continue;
    }

    if (record === null || typeof record !== "object") continue;
    if (!("topic" in record) || !("summary" in record)) continue;

    const { topic, summary } = record;
    if (typeof topic !== "string" || !topic.trim()) continue;
    if (typeof summary !== "string" || !summary.trim()) continue;

    const sections = reportSections(summary);
    const text = Object.entries(sections)
      .filter(([name]) => name !== "sentiment")
      .map(([, value]) => value)
      .join("\n");

    reports.push({ file: entry, topic: topic.trim(), sections, text });
  }

  return reports;
}

function countRules(reports: Report[], rules: Rule[]): ChartRow[] {
  return rules
    .map(({ label, pattern }) => {
      const files = reports
        .filter((report) => pattern.test(report.text))
        .map((report) => report.file);

      return { label, count: files.length, files };
    })
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function chartData(reports: Report[], topic?: string): AnalysisData {
  const selected = topic === undefined
    ? reports
    : reports.filter((report) => report.topic === topic);

  const sentiment = new Map<string, number>();
  for (const report of selected) {
    const match = SENTIMENT_START.exec(report.sections.sentiment ?? "");
    if (match) {
      const label = match[1].toLowerCase();
      sentiment.set(label, (sentiment.get(label) ?? 0) + 1);
    }
  }

  const keywordReports = selected.map((report) => ({
    ...report,
    text: [
      report.sections.themes ?? "",
      report.sections["key points"] ?? "",
    ].join("\n"),
  }));

  return {
    themes: countRules(selected, THEME_RULES),
    sentiment: sentiment.size
      ? SENTIMENT_LABELS.map((label) => ({
          label,
          count: sentiment.get(label.toLowerCase()) ?? 0,
        }))
      : [],
    keywords: countRules(keywordReports, CATEGORY_RULES),
  };
}

function countChart(title: string, rows: ChartRow[]) {
  return {
    title,
    description: `${title} by number of interviews.`,
    data: { values: rows.map(({ label, count }) => ({ label, count })) },
    height: { step: 25 },
    mark: { type: "bar", color: "#357d70" },
    encoding: {
      x: {
        field: "count",
        type: "quantitative",
        title: "Number of interviews",
        axis: { tickMinStep: 1, format: "d" },
      },
      y: {
        field: "label",
        type: "nominal",
        title: null,
        sort: rows.map(({ label }) => label),
        axis: { labelLimit: 220 },
      },
      tooltip: [
        { field: "label", type: "nominal", title },
        { field: "count", type: "quantitative", title: "Interviews" },
      ],
    },
  };
}

export function buildChartSpecs(data: AnalysisData) {
  return {
    themes: countChart("Themes", data.themes),
    sentiment: countChart("Sentiment", data.sentiment),
    keywords: countChart("Keyword categories", data.keywords),
  };
}

export function formatText(data: AnalysisData, total: number): string {
  const lines: string[] = [
    `Interviuri analizate: ${total}`,
    "",
    "TEME (nr. de fișiere în care apar)",
  ];

  data.themes.forEach((row, i) => {
    lines.push(`${String(i + 1).padStart(2)}. ${row.label} — ${row.count}/${total}`);
  });

  lines.push("", "CATEGORII DE CUVINTE-CHEIE");
  data.keywords.forEach(({ label, count }) => lines.push(`  - ${label} (${count})`));

  if (data.sentiment.length) {
    lines.push("", "SENTIMENT");
    data.sentiment.forEach(({ label, count }) => {
      if (count) lines.push(`  - ${label}: ${count}`);
    });
  }

  return lines.join("\n");
}

const script = process.argv[1];

if (script && pathToFileURL(resolve(script)).href === import.meta.url) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const directory = args.find((arg) => !arg.startsWith("--"));
  const reports = loadReports(directory);
  const data = chartData(reports);

  if (asJson) {
    console.log(JSON.stringify({
      reportCount: reports.length,
      ...data,
      charts: buildChartSpecs(data),
    }, null, 2));
  } else {
    console.log(formatText(data, reports.length));
  }
}