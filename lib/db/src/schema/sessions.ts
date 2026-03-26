import { pgTable, text, integer, boolean, timestamp, serial } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const sessionsTable = pgTable("sessions", {
  id: text("id").primaryKey(),
  partner1Name: text("partner1_name").notNull(),
  partner2Name: text("partner2_name").notNull(),
  currentQuestionIndex: integer("current_question_index").notNull().default(0),
  completed: boolean("completed").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const answersTable = pgTable("answers", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => sessionsTable.id, { onDelete: "cascade" }),
  questionIndex: integer("question_index").notNull(),
  partner: text("partner").notNull(),
  answerText: text("answer_text").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const analysisTable = pgTable("analysis", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => sessionsTable.id, { onDelete: "cascade" }),
  partner1Sentiment: text("partner1_sentiment").notNull(),
  partner2Sentiment: text("partner2_sentiment").notNull(),
  coupleSentiment: text("couple_sentiment").notNull(),
  popCultureCouple: text("pop_culture_couple").notNull(),
  popCultureJustification: text("pop_culture_justification").notNull(),
  connectionSuggestions: text("connection_suggestions").array().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSessionSchema = createInsertSchema(sessionsTable).omit({ createdAt: true, updatedAt: true });
export const insertAnswerSchema = createInsertSchema(answersTable).omit({ id: true, createdAt: true });
export const insertAnalysisSchema = createInsertSchema(analysisTable).omit({ id: true, createdAt: true });

export type Session = typeof sessionsTable.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Answer = typeof answersTable.$inferSelect;
export type InsertAnswer = z.infer<typeof insertAnswerSchema>;
export type Analysis = typeof analysisTable.$inferSelect;
export type InsertAnalysis = z.infer<typeof insertAnalysisSchema>;
