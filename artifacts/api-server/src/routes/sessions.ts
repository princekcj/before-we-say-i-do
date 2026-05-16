import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, sessionsTable, answersTable, analysisTable } from "@workspace/db";
import {
  CreateSessionBody,
  EnsureSessionBody,
  EnsureSessionParams,
  UpdateSessionBody,
  SaveAnswerBody,
  GetSessionParams,
  UpdateSessionParams,
  SaveAnswerParams,
  AnalyzeSessionParams,
} from "@workspace/api-zod";
import { anthropic } from "@workspace/integrations-anthropic-ai";

const router: IRouter = Router();

const DB_WRITE_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withDbRetry<T>(operation: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= DB_WRITE_ATTEMPTS; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      console.error(`${operation} attempt ${attempt}/${DB_WRITE_ATTEMPTS} failed`, error);

      if (attempt < DB_WRITE_ATTEMPTS) {
        await sleep(250 * attempt);
      }
    }
  }

  throw lastError;
}

type SessionInput = {
  id: string;
  partner1Name: string;
  partner2Name: string;
};

async function persistSession({ id, partner1Name, partner2Name }: SessionInput) {
  return withDbRetry(`persist session ${id}`, async () => {
    const [session] = await db
      .insert(sessionsTable)
      .values({ id, partner1Name, partner2Name })
      .onConflictDoUpdate({
        target: sessionsTable.id,
        set: { partner1Name, partner2Name, updatedAt: new Date() },
      })
      .returning();

    if (!session) {
      throw new Error(`Session persistence returned no row for ${id}`);
    }

    return session;
  });
}

router.post("/sessions", async (req, res): Promise<void> => {
  const parsed = CreateSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const id = parsed.data.id ?? randomUUID();

  try {
    const session = await persistSession({ ...parsed.data, id });
    res.status(201).json(session);
  } catch {
    res.status(503).json({ error: "Could not persist session to the database. Please try again." });
  }
});

router.put("/sessions/:id", async (req, res): Promise<void> => {
  const params = EnsureSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = EnsureSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const session = await persistSession({ ...parsed.data, id: params.data.id });
    res.json(session);
  } catch {
    res.status(503).json({ error: "Could not persist session to the database. Please try again." });
  }
});

router.get("/sessions/:id", async (req, res): Promise<void> => {
  const params = GetSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.id));

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const answers = await db
    .select()
    .from(answersTable)
    .where(eq(answersTable.sessionId, session.id));

  const [analysis] = await db
    .select()
    .from(analysisTable)
    .where(eq(analysisTable.sessionId, session.id));

  res.json({ ...session, answers, analysis: analysis ?? null });
});

router.patch("/sessions/:id", async (req, res): Promise<void> => {
  const params = UpdateSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [session] = await db
    .update(sessionsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(sessionsTable.id, params.data.id))
    .returning();

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  res.json(session);
});

router.post("/sessions/:id/answers", async (req, res): Promise<void> => {
  const params = SaveAnswerParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = SaveAnswerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.id));

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const [existing] = await db
    .select()
    .from(answersTable)
    .where(
      and(
        eq(answersTable.sessionId, params.data.id),
        eq(answersTable.questionIndex, parsed.data.questionIndex),
        eq(answersTable.partner, parsed.data.partner),
      )
    );

  let answer;
  if (existing) {
    [answer] = await db
      .update(answersTable)
      .set({ answerText: parsed.data.answerText })
      .where(eq(answersTable.id, existing.id))
      .returning();
  } else {
    [answer] = await db
      .insert(answersTable)
      .values({ sessionId: params.data.id, ...parsed.data })
      .returning();
  }

  res.json(answer);
});

router.post("/sessions/:id/analyze", async (req, res): Promise<void> => {
  const params = AnalyzeSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.id));

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  const answers = await db
    .select()
    .from(answersTable)
    .where(eq(answersTable.sessionId, session.id));

  if (answers.length === 0) {
    res.status(400).json({ error: "No answers to analyze" });
    return;
  }

  const partner1Answers = answers.filter((a) => a.partner === "partner1");
  const partner2Answers = answers.filter((a) => a.partner === "partner2");

  const formatAnswers = (partnerAnswers: typeof answers, partnerName: string) => {
    return partnerAnswers
      .map((a) => `Q${a.questionIndex + 1}: ${a.answerText}`)
      .join("\n");
  };

  const prompt = `You are analyzing responses from a couple doing a premarital questionnaire called "Before We Say I Do". 

${session.partner1Name}'s answers:
${formatAnswers(partner1Answers, session.partner1Name)}

${session.partner2Name}'s answers:
${formatAnswers(partner2Answers, session.partner2Name)}

Please analyze their responses and provide the following in valid JSON format (no markdown, just raw JSON):
{
  "partner1Sentiment": "A 2-3 sentence analysis of ${session.partner1Name}'s overall emotional tone and themes in their responses",
  "partner2Sentiment": "A 2-3 sentence analysis of ${session.partner2Name}'s overall emotional tone and themes in their responses",
  "coupleSentiment": "A 2-3 sentence analysis of their compatibility and collective dynamic based on their responses together",
  "popCultureCouple": "Name of a specific pop culture couple they most resemble (e.g. 'Jim & Pam from The Office', 'Monica & Chandler from Friends')",
  "popCultureJustification": "A funny, warm 2-3 sentence explanation of why they're like this pop culture couple, based on their actual responses",
  "connectionSuggestions": [
    "First actionable, faith-aligned suggestion for deepening their connection based on their responses",
    "Second actionable suggestion",
    "Third actionable suggestion"
  ]
}`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });

  const content = message.content[0];
  if (content.type !== "text") {
    res.status(500).json({ error: "Unexpected AI response format" });
    return;
  }

  let analysisData: {
    partner1Sentiment: string;
    partner2Sentiment: string;
    coupleSentiment: string;
    popCultureCouple: string;
    popCultureJustification: string;
    connectionSuggestions: string[];
  };

  try {
    const jsonText = content.text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    analysisData = JSON.parse(jsonText);
  } catch {
    res.status(500).json({ error: "Failed to parse AI analysis" });
    return;
  }

  const [existing] = await db
    .select()
    .from(analysisTable)
    .where(eq(analysisTable.sessionId, session.id));

  let analysis;
  if (existing) {
    [analysis] = await db
      .update(analysisTable)
      .set(analysisData)
      .where(eq(analysisTable.id, existing.id))
      .returning();
  } else {
    [analysis] = await db
      .insert(analysisTable)
      .values({ sessionId: session.id, ...analysisData })
      .returning();
  }

  res.json(analysis);
});

router.post("/sessions/:id/analyze-category", async (req, res): Promise<void> => {
  const sessionId = req.params?.id;
  if (!sessionId || typeof sessionId !== "string") {
    res.status(400).json({ error: "Invalid session id" });
    return;
  }

  const { category, partner1Name, partner2Name, qaPairs } = req.body;
  if (!category || !partner1Name || !partner2Name || !Array.isArray(qaPairs)) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const qaFormatted = qaPairs.map((qa, i) =>
    `Question ${i + 1}: ${qa.question}\n${partner1Name}: ${qa.partner1Answer || "(no answer)"}\n${partner2Name}: ${qa.partner2Answer || "(no answer)"}`
  ).join("\n\n");

  const prompt = `You are a warm, insightful relationship counselor analyzing a couple's responses to the "${category}" section of a premarital questionnaire called "Before We Say I Do".

${partner1Name} and ${partner2Name} answered these questions:

${qaFormatted}

Based on their responses, provide a brief, encouraging JSON analysis (no markdown, raw JSON only):
{
  "title": "A short, warm 3-5 word title capturing the essence of their dynamic in this category (e.g. 'Beautifully in Sync', 'Growing Together', 'Strong Foundation')",
  "insight": "2-3 warm, specific sentences highlighting what stood out about their responses in this category. Be encouraging but honest. Reference their actual answers.",
  "harmony": "one of: 'aligned' | 'growing' | 'exploring' — based on how well their values match in this category",
  "tip": "One specific, actionable suggestion for this category based on their responses. Keep it practical and faith-aligned if relevant."
}`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    messages: [{ role: "user", content: prompt }],
  });

  const content = message.content[0];
  if (content.type !== "text") {
    res.status(500).json({ error: "Unexpected AI response format" });
    return;
  }

  try {
    const jsonText = content.text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const data = JSON.parse(jsonText);
    res.json(data);
  } catch {
    res.status(500).json({ error: "Failed to parse AI response" });
  }
});

export default router;
