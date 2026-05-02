import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import multer from "multer";
import OpenAI from "openai";
import pdf from "pdf-parse";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = process.env.PORT || 3001;
const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENT_CONTEXT_CHARS = 12000;
const documentStore = new Map();

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});
app.use(express.static(path.join(__dirname, "dist")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
  },
  fileFilter: (_req, file, callback) => {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfName = file.originalname.toLowerCase().endsWith(".pdf");

    if (!isPdfMime && !isPdfName) {
      return callback(new Error("Only PDF files are allowed."));
    }

    return callback(null, true);
  },
});

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    const error = new Error("OPENAI_API_KEY is not configured.");
    error.statusCode = 500;
    throw error;
  }

  return new OpenAI({ apiKey });
}

function normalizeChatHistory(history) {
  if (!Array.isArray(history)) {
    return [];
  }

  return history
    .filter((entry) => {
      return (
        entry &&
        typeof entry === "object" &&
        (entry.role === "user" || entry.role === "assistant") &&
        typeof entry.content === "string" &&
        entry.content.trim()
      );
    })
    .map((entry) => ({
      role: entry.role,
      content: entry.content.trim(),
    }));
}

app.get("/api/health", (_req, res) => {
  return res.status(200).json({ ok: true, documentsLoaded: documentStore.size });
});

app.post("/api/upload", upload.single("document"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "PDF file is required in the 'document' field." });
    }

    console.log(
      `Parsing PDF "${req.file.originalname}" (${req.file.size} bytes, ${req.file.mimetype}).`,
    );

    const parsedPdf = await pdf(req.file.buffer);
    const text = parsedPdf.text?.replace(/\s+/g, " ").trim();

    if (!text) {
      return res.status(422).json({ error: "Could not extract readable text from this PDF." });
    }

    const documentId = randomUUID();
    const storedDocument = {
      id: documentId,
      filename: req.file.originalname,
      text,
      uploadedAt: new Date().toISOString(),
    };

    documentStore.set(documentId, storedDocument);

    console.log(
      `Stored document ${documentId} (${storedDocument.filename}) with ${text.length} characters.`,
    );

    return res.status(201).json({
      documentId,
      filename: storedDocument.filename,
      uploadedAt: storedDocument.uploadedAt,
      characters: text.length,
      preview: text.slice(0, 280),
    });
  } catch (error) {
    console.error("PDF upload failed:", error);
    return next(error);
  }
});

app.post("/api/chat", async (req, res, next) => {
  try {
    const { documentId, message, history } = req.body ?? {};
    const trimmedMessage = typeof message === "string" ? message.trim() : "";

    if (!documentId || typeof documentId !== "string") {
      return res.status(400).json({ error: "documentId is required." });
    }

    if (!trimmedMessage) {
      return res.status(400).json({ error: "message is required." });
    }

    const document = documentStore.get(documentId);

    if (!document) {
      return res.status(404).json({ error: "Document not found. Upload the PDF again." });
    }

    const openai = getOpenAIClient();
    const normalizedHistory = normalizeChatHistory(history);
    const documentContext =
      document.text.length > MAX_DOCUMENT_CONTEXT_CHARS
        ? `${document.text.slice(0, MAX_DOCUMENT_CONTEXT_CHARS)}\n\n[Document truncated for context window.]`
        : document.text;

    const historyText = normalizedHistory
      .map((entry) => `${entry.role === "assistant" ? "Assistant" : "User"}: ${entry.content}`)
      .join("\n\n");
    const question = historyText
      ? `${historyText}\n\nUser: ${trimmedMessage}`
      : trimmedMessage;

    const response = await openai.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `You are an AI document assistant. Answer questions using only the uploaded PDF text. If the answer is not present in the document, say that clearly. Quote short snippets when helpful, but keep answers concise and practical.\n\nDocument name: ${document.filename}\n\nDocument:\n${documentContext}\n\nQuestion:\n${question}`,
            },
          ],
        },
      ],
    });

    const answer =
      response.output_text ||
      response.output?.[0]?.content?.find((c) => c.type === "output_text")?.text ||
      response.output?.[0]?.content?.find((c) => c.type === "refusal")?.refusal ||
      "No answer returned.";

    if (!answer || answer === "No answer returned.") {
      console.error("OpenAI returned an empty answer for document chat.", {
        documentId,
        filename: document.filename,
      });
      return res.status(502).json({ error: "OpenAI returned an empty answer." });
    }

    console.log(`Answered chat message for document ${documentId}.`);

    return res.status(200).json({
      answer,
      documentId,
      filename: document.filename,
    });
  } catch (error) {
    console.error("Chat request failed:", error);
    return next(error);
  }
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "PDF must be 10MB or smaller." });
    }

    return res.status(400).json({ error: error.message || "Upload failed." });
  }

  if (error?.message === "Only PDF files are allowed.") {
    return res.status(400).json({ error: error.message });
  }

  const statusCode = error?.statusCode || 500;
  return res.status(statusCode).json({
    error: error?.message || "Unexpected server error.",
  });
});

app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "API route not found." });
  }

  return res.sendFile(path.join(__dirname, "dist", "index.html"));
});

app.listen(PORT, () => {
  console.log(`AI document chat backend is running on http://localhost:${PORT}`);
});
