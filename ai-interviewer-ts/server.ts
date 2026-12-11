import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chartData, loadReports } from "./analysis.ts";
import { InterviewService } from "./interview.ts";
import { claudeModel } from "./llm.ts";
import type { InterviewModel } from "./llm.ts";

const REPORT_DIRECTORY = fileURLToPath(new URL("./interviews/", import.meta.url));
const MAX_BODY_BYTES = 64_000;
const STATIC_FILES = new Map<string, readonly [string, string]>([
  ["/", ["interview.html", "text/html"]],
  ["/analysis", ["analysis.html", "text/html"]],
  ["/shared.css", ["shared.css", "text/css"]],
  ["/interview.css", ["interview.css", "text/css"]],
  ["/analysis.css", ["analysis.css", "text/css"]],
  ["/theme.js", ["theme.ts", "text/javascript"]],
  ["/navigation.js", ["navigation.ts", "text/javascript"]],
  ["/welcome.js", ["welcome.ts", "text/javascript"]],
  ["/interview.js", ["interview.ts", "text/javascript"]],
  ["/analysis.js", ["analysis.ts", "text/javascript"]],
] as const);

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

async function body(request: IncomingMessage): Promise<{ topic?: unknown; message?: unknown; revision?: unknown }> {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    throw new HttpError(415, "Send the request as JSON.");
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new HttpError(413, "This message is too long.");
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    // The request is handled as an invalid payload below.
  }
  throw new HttpError(400, "The request body is invalid.");
}

function requiredText(value: unknown, limit: number, label: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
    throw new HttpError(400, `Enter a ${label} of 1–${limit} characters.`);
  }
  return value.trim();
}

function publicFile(name: string) {
  return new URL(`./public/${name}`, import.meta.url);
}

async function readAsset([name, mime]: readonly [string, string]) {
  const source = await readFile(publicFile(name), "utf8");
  return {
    content: name.endsWith(".ts") ? stripTypeScriptTypes(source) : source,
    type: `${mime}; charset=utf-8`,
  };
}

async function uiVersion() {
  const files = await Promise.all([
    ...Array.from(STATIC_FILES.values(), ([name]) => name),
    "dev-reload.ts",
  ].map((name) => stat(publicFile(name), { bigint: true })));
  return files.map(({ mtimeNs, size }) => `${mtimeNs}.${size}`).join("-");
}

export async function createApp(model: InterviewModel = claudeModel, directory = REPORT_DIRECTORY, liveReload = false) {
  const service = new InterviewService(model, directory);
  const assets = liveReload ? null : new Map(await Promise.all(
    Array.from(STATIC_FILES, async ([path, definition]) => [path, await readAsset(definition)] as const),
  ));
  return createServer(async (request, response) => {
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("content-security-policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
      const method = request.method;
      if (method === "GET") {
        if (liveReload && pathname === "/__dev/version") {
          return json(response, 200, { version: await uiVersion() });
        }

        const definition = liveReload && pathname === "/__dev/reload.js"
          ? ["dev-reload.ts", "text/javascript"] as const
          : STATIC_FILES.get(pathname);
        const asset = assets?.get(pathname) ?? (definition && await readAsset(definition));
        if (asset) {
          const html = asset.type.startsWith("text/html");
          const content = liveReload && html
            ? asset.content.replace("</head>", `  <script defer src="/__dev/reload.js" data-version="${await uiVersion()}"></script>\n  </head>`)
            : asset.content;
          response.setHeader("content-type", asset.type);
          if (liveReload) response.setHeader("cache-control", "no-store");
          response.end(content);
          return;
        }
      }

      if (method === "GET" && pathname === "/api/analysis") {
        const reports = loadReports(directory);
        const topic = searchParams.get("topic") ?? undefined;
        const topics = [...new Set(reports.map((report) => report.topic))].sort();
        const count = topic === undefined ? reports.length : reports.filter((report) => report.topic === topic).length;
        return json(response, 200, { topics, count, ...chartData(reports, topic) });
      }

      if (method === "POST" && pathname === "/api/interviews") {
        const { topic } = await body(request);
        return json(response, 201, await service.start(requiredText(topic, 240, "topic")));
      }

      const route = /^\/api\/interviews\/([a-f0-9-]{36})(?:\/(messages|retry|download))?$/.exec(pathname);
      if (!route) throw new HttpError(404, "Page not found.");
      const [, id, action] = route;

      if (method === "GET" && action === "download") {
        const current = service.get(id);
        if (!current?.summary) throw new HttpError(404, "Report not found.");
        const report = await readFile(join(directory, `${id}.json`));
        response.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${id}.json"`,
          "cache-control": "no-store",
        });
        response.end(report);
        return;
      }

      let state;
      if (method === "GET" && !action) {
        state = service.get(id);
      } else if (method === "POST" && action === "messages") {
        const { message, revision } = await body(request);
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
          throw new HttpError(400, "The interview revision is invalid.");
        }
        state = await service.message(id, revision, requiredText(message, 6000, "message"));
      } else if (method === "POST" && action === "retry") {
        state = await service.retry(id);
      }
      if (!state) throw new HttpError(404, "Interview not found.");
      return json(response, 200, state);
    } catch (error) {
      if (error instanceof HttpError) return json(response, error.status, { error: error.message });
      console.error("Request failed", error);
      return json(response, 500, { error: "The server could not complete this request." });
    }
  });
}

const entry = process.argv[1];
if (entry && pathToFileURL(resolve(entry)).href === import.meta.url) {
  const server = await createApp(claudeModel, process.env.INTERVIEWS_DIR || REPORT_DIRECTORY, process.argv.includes("--dev"));
  const port = Number(process.env.PORT ?? 8501);
  const host = process.env.HOST ?? "127.0.0.1";
  server.listen(port, host, () => console.log(`Mini AI Interviewer at http://${host}:${port}`));
}
