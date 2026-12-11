import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { InterviewModel, TokenUsage, Turn, UsageObserver } from "./llm.ts";

export const QUESTION_COUNT = 4;

type Record = {
  topic: string;
  created_at: string;
  turns: Turn[];
  summary: string | null;
  token_usage: TokenUsage;
};
export type ChatMessage = { role: "assistant" | "user"; text: string };
type Session = {
  id: string;
  record: Record;
  messages: ChatMessage[];
  original: string | null;
  current: string | null;
  error: string | null;
  revision: number;
  busy: boolean;
  complete: boolean;
  usageNeedsSave: boolean;
};

export class InterviewService {
  private sessions = new Map<string, Session>();
  private model: InterviewModel;
  private directory: string;

  constructor(model: InterviewModel, directory: string) {
    this.model = model;
    this.directory = directory;
  }

  private snapshot(session: Session) {
    return {
      id: session.id,
      topic: session.record.topic,
      answered: session.record.turns.length,
      total: QUESTION_COUNT,
      messages: session.messages,
      summary: session.complete ? session.record.summary : null,
      error: session.error,
      canRetry: Boolean(session.error && !session.current && !session.complete),
      canAnswer: Boolean(session.current && !session.complete),
      revision: session.revision,
    };
  }

  private async save(session: Session) {
    await mkdir(this.directory, { recursive: true });
    const path = join(this.directory, `${session.id}.json`);
    const temporary = `${path}.tmp`;
    await writeFile(temporary, `${JSON.stringify(session.record, null, 2)}\n`, "utf8");
    await rename(temporary, path);
    session.usageNeedsSave = false;
  }

  private trackUsage(session: Session): UsageObserver {
    return ({ input_tokens, output_tokens }) => {
      session.record.token_usage.input_tokens += input_tokens;
      session.record.token_usage.output_tokens += output_tokens;
      session.usageNeedsSave = true;
    };
  }

  private async advance(session: Session) {
    const { record } = session;
    if (record.turns.length) await this.save(session);
    if (record.turns.length === QUESTION_COUNT) {
      if (record.summary === null) {
        record.summary = await this.model.summary(record.topic, record.turns, this.trackUsage(session));
      }
      await this.save(session);
      session.complete = true;
      return;
    }

    const question = await this.model.question(record.topic, record.turns, QUESTION_COUNT, this.trackUsage(session));
    session.original = question;
    session.current = question;
    session.messages.push({ role: "assistant", text: question });
  }

  private async run(session: Session, work: () => Promise<void>) {
    session.busy = true;
    session.error = null;
    try {
      await work();
    } catch (error) {
      session.error = error instanceof Error && "code" in error
        ? "Could not save the interview. Check the folder's write permissions."
        : error instanceof Error ? error.message : "The interview could not continue.";
    } finally {
      try {
        if (session.usageNeedsSave) await this.save(session);
      } catch {
        session.error = "Could not save the interview. Check the folder's write permissions.";
      }
      session.busy = false;
    }
    return this.snapshot(session);
  }

  async start(topic: string) {
    const session: Session = {
      id: randomUUID(),
      record: {
        topic, created_at: new Date().toISOString(), turns: [], summary: null,
        token_usage: { input_tokens: 0, output_tokens: 0 },
      },
      messages: [], original: null, current: null, error: null, revision: 0,
      busy: false, complete: false, usageNeedsSave: false,
    };
    this.sessions.set(session.id, session);
    return this.run(session, () => this.advance(session));
  }

  get(id: string) {
    const session = this.sessions.get(id);
    return session ? this.snapshot(session) : null;
  }

  async message(id: string, revision: number, message: string) {
    const session = this.sessions.get(id);
    if (!session) return null;
    const { current, original, record } = session;
    if (session.busy || revision !== session.revision || !current || !original || session.complete) {
      return this.snapshot(session);
    }

    return this.run(session, async () => {
      const result = await this.model.review(
        record.topic, original, current, message, record.turns, this.trackUsage(session),
      );
      session.messages.push({ role: "user", text: message });
      session.revision += 1;
      if (result.decision !== "ACCEPT") {
        session.current = result.question;
        session.messages.push({ role: "assistant", text: result.question });
        return;
      }

      record.turns.push({ question: current, answer: message });
      session.current = null;
      await this.advance(session);
    });
  }

  async retry(id: string) {
    const session = this.sessions.get(id);
    if (!session) return null;
    if (session.busy || session.complete || session.current || !session.error) return this.snapshot(session);
    return this.run(session, () => this.advance(session));
  }
}
