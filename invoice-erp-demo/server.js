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
const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PRODUCTION = NODE_ENV === "production";
const PORT = process.env.PORT || 3001;
const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENT_CONTEXT_CHARS = 12000;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";
const PDF_SIGNATURE = "%PDF-";
const documentStore = new Map();
const distPath = path.join(__dirname, "dist");

const app = express();
app.disable("x-powered-by");

if (!IS_PRODUCTION || process.env.CORS_ORIGIN) {
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map((item) => item.trim()) : true,
    }),
  );
}

app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});
app.use(express.static(distPath));

function createHttpError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.details = details;
  return error;
}

function sendError(res, error, fallbackMessage = "Unexpected server error.") {
  const statusCode = error?.statusCode || 500;
  const requestId = randomUUID();

  if (statusCode >= 500) {
    console.error(`[${requestId}]`, error);
  }

  return res.status(statusCode).json({
    error: {
      message: statusCode >= 500 && IS_PRODUCTION ? fallbackMessage : error?.message || fallbackMessage,
      code: error?.code || "INTERNAL_ERROR",
      requestId,
      ...(error?.details ? { details: error.details } : {}),
    },
  });
}

function sanitizeFilename(filename) {
  return path.basename(filename || "document.pdf").replace(/[^\w.\-() ]/g, "_");
}

function isPdfBuffer(buffer) {
  return Buffer.isBuffer(buffer) && buffer.subarray(0, PDF_SIGNATURE.length).toString("utf8") === PDF_SIGNATURE;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
  },
  fileFilter: (_req, file, callback) => {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfName = file.originalname.toLowerCase().endsWith(".pdf");

    if (!isPdfMime && !isPdfName) {
      return callback(createHttpError(400, "Only PDF files are allowed.", "INVALID_FILE_TYPE"));
    }

    return callback(null, true);
  },
});

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw createHttpError(500, "OPENAI_API_KEY is not configured.", "OPENAI_API_KEY_MISSING");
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
  return res.status(200).json({
    ok: true,
    environment: NODE_ENV,
    documentsLoaded: documentStore.size,
  });
});

app.post("/api/upload", upload.single("document"), async (req, res, next) => {
  try {
    if (!req.file) {
      throw createHttpError(
        400,
        "PDF file is required in the 'document' field.",
        "DOCUMENT_FILE_REQUIRED",
      );
    }

    if (!req.file.buffer?.length || !isPdfBuffer(req.file.buffer)) {
      throw createHttpError(
        400,
        "The uploaded file does not appear to be a valid PDF.",
        "INVALID_PDF_SIGNATURE",
      );
    }

    const safeFilename = sanitizeFilename(req.file.originalname);

    console.log(
      `Parsing PDF "${safeFilename}" (${req.file.size} bytes, ${req.file.mimetype}).`,
    );

    const parsedPdf = await pdf(req.file.buffer);
    const text = parsedPdf.text?.replace(/\s+/g, " ").trim();

    if (!text) {
      throw createHttpError(
        422,
        "Could not extract readable text from this PDF.",
        "PDF_TEXT_EXTRACTION_FAILED",
      );
    }

    const documentId = randomUUID();
    const storedDocument = {
      id: documentId,
      filename: safeFilename,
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
      throw createHttpError(400, "documentId is required.", "DOCUMENT_ID_REQUIRED");
    }

    if (!trimmedMessage) {
      throw createHttpError(400, "message is required.", "MESSAGE_REQUIRED");
    }

    const document = documentStore.get(documentId);

    if (!document) {
      throw createHttpError(
        404,
        "Document not found. Upload the PDF again.",
        "DOCUMENT_NOT_FOUND",
      );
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
      model: OPENAI_MODEL,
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
      throw createHttpError(502, "OpenAI returned an empty answer.", "OPENAI_EMPTY_RESPONSE");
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

app.use((error, _req, _res, next) => {
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return next(createHttpError(400, "Request body must be valid JSON.", "INVALID_JSON"));
  }

  return next(error);
});

app.use((error, _req, res) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return sendError(
        res,
        createHttpError(413, "PDF must be 10MB or smaller.", "FILE_TOO_LARGE"),
      );
    }

    return sendError(
      res,
      createHttpError(400, error.message || "Upload failed.", "UPLOAD_FAILED"),
    );
  }

  return sendError(res, error);
});

app.use((req, res, next) => {
  if (req.path === "/api" || req.path.startsWith("/api/")) {
    return sendError(res, createHttpError(404, "API route not found.", "API_ROUTE_NOT_FOUND"));
  }

  if (req.method !== "GET") {
    return next();
  }

  return res.sendFile(path.join(distPath, "index.html"));
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled promise rejection:", error);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
});

app.listen(PORT, () => {
  console.log(`AI document chat backend is running on http://localhost:${PORT}`);
});
