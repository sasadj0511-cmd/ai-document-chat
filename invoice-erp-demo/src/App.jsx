import { useEffect, useRef, useState } from "react";
import "./App.css";

const ACCEPTED_TYPES = ".pdf,application/pdf";
const MAX_PDF_SIZE_MB = 10;
const MAX_PREVIEW_MESSAGES = 8;

const initialAssistantMessage = {
  id: "assistant-intro",
  role: "assistant",
  content:
    "Upload a PDF and ask questions about its contents. Answers stay grounded in the extracted document text.",
};

function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [documentInfo, setDocumentInfo] = useState(null);
  const [messages, setMessages] = useState([initialAssistantMessage]);
  const [prompt, setPrompt] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [chatError, setChatError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [answering, setAnswering] = useState(false);
  const chatViewportRef = useRef(null);

  useEffect(() => {
    if (!chatViewportRef.current) {
      return;
    }

    chatViewportRef.current.scrollTop = chatViewportRef.current.scrollHeight;
  }, [messages, answering]);

  const canUpload = Boolean(selectedFile) && !uploading;
  const canAskQuestion = Boolean(documentInfo?.documentId) && prompt.trim() && !answering;

  async function handleUploadSubmit(event) {
    event.preventDefault();
    setUploadError("");
    setChatError("");

    if (!selectedFile) {
      setUploadError("Choose a PDF before uploading.");
      return;
    }

    if (selectedFile.size > MAX_PDF_SIZE_MB * 1024 * 1024) {
      setUploadError(`PDF must be ${MAX_PDF_SIZE_MB}MB or smaller.`);
      return;
    }

    const formData = new FormData();
    formData.append("document", selectedFile);

    setUploading(true);

    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const payload = await readJson(response);

      if (!response.ok) {
        throw new Error(getApiErrorMessage(payload, "Upload failed."));
      }

      setDocumentInfo(payload);
      setMessages([
        initialAssistantMessage,
        {
          id: `upload-${payload.documentId}`,
          role: "assistant",
          content: `Loaded ${payload.filename}. Ask about clauses, dates, totals, obligations, or request a summary.`,
        },
      ]);
      setPrompt("");
      setSelectedFile(null);
    } catch (error) {
      setUploadError(error.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleChatSubmit(event) {
    event.preventDefault();
    setChatError("");

    const question = prompt.trim();
    if (!documentInfo?.documentId || !question) {
      return;
    }

    const userMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: question,
    };

    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setPrompt("");
    setAnswering(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          documentId: documentInfo.documentId,
          message: question,
          history: nextMessages
            .filter((entry) => entry.role === "user" || entry.role === "assistant")
            .slice(-MAX_PREVIEW_MESSAGES)
            .map(({ role, content }) => ({ role, content })),
        }),
      });
      const payload = await readJson(response);

      if (!response.ok) {
        throw new Error(getApiErrorMessage(payload, "Could not get an answer."));
      }

      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: payload.answer,
        },
      ]);
    } catch (error) {
      setChatError(error.message || "Could not get an answer.");
      setMessages(messages);
      setPrompt(question);
    } finally {
      setAnswering(false);
    }
  }

  function handleFileChange(event) {
    const nextFile = event.target.files?.[0] || null;
    setSelectedFile(nextFile);
    setUploadError("");
  }

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          Production-ready AI document processing MVP
        </div>
        <h1>Upload a PDF. Ask grounded questions. Deploy the whole app to Render.</h1>
        <p className="hero-copy">
          This React + Express MVP extracts text from uploaded PDFs, stores the document in server
          memory, and sends grounded questions to OpenAI through a single `/api/chat` endpoint.
        </p>

        <div className="hero-metrics">
          <article className="metric-card">
            <strong>Vite + React</strong>
            <span>Single-page frontend served by Express in production.</span>
          </article>
          <article className="metric-card">
            <strong>Secure PDF intake</strong>
            <span>Extension, MIME, size, and PDF signature checks before parsing.</span>
          </article>
          <article className="metric-card">
            <strong>Render-friendly</strong>
            <span>One web service, one build command, one start command.</span>
          </article>
        </div>
      </section>

      <section className="workspace-grid">
        <article className="card upload-card">
          <div className="card-heading">
            <div>
              <p className="label">Step 1</p>
              <h2>Upload PDF</h2>
            </div>
            <span className="badge">{MAX_PDF_SIZE_MB}MB limit</span>
          </div>

          <form onSubmit={handleUploadSubmit} className="stack">
            <label className="file-picker">
              <span>Select document</span>
              <input type="file" accept={ACCEPTED_TYPES} onChange={handleFileChange} />
            </label>

            <div className="file-meta">
              <span>{selectedFile ? selectedFile.name : "No file selected yet."}</span>
              <span>{selectedFile ? formatBytes(selectedFile.size) : "PDF only"}</span>
            </div>

            {uploadError ? (
              <div className="notice error" role="alert">
                {uploadError}
              </div>
            ) : null}

            <button type="submit" disabled={!canUpload}>
              {uploading ? "Uploading and parsing..." : "Upload PDF"}
            </button>
          </form>

          <div className="document-summary">
            <div className="card-heading compact">
              <div>
                <p className="label">Step 2</p>
                <h3>Document status</h3>
              </div>
            </div>

            {documentInfo ? (
              <div className="summary-grid">
                <div>
                  <span className="summary-label">Filename</span>
                  <strong>{documentInfo.filename}</strong>
                </div>
                <div>
                  <span className="summary-label">Extracted text</span>
                  <strong>{documentInfo.characters.toLocaleString()} chars</strong>
                </div>
                <div>
                  <span className="summary-label">Uploaded</span>
                  <strong>{formatDate(documentInfo.uploadedAt)}</strong>
                </div>
                <div className="preview-block">
                  <span className="summary-label">Preview</span>
                  <p>{documentInfo.preview || "Preview unavailable."}</p>
                </div>
              </div>
            ) : (
              <div className="empty-state">
                Upload a PDF to unlock the chat panel and generate a quick text preview.
              </div>
            )}
          </div>
        </article>

        <article className="card chat-card">
          <div className="card-heading">
            <div>
              <p className="label">Step 3</p>
              <h2>Ask the document</h2>
            </div>
            <span className="badge muted">
              {documentInfo ? "Document ready" : "Waiting for upload"}
            </span>
          </div>

          <div className="chat-viewport" ref={chatViewportRef}>
            {messages.map((message) => (
              <article key={message.id} className={`message ${message.role}`}>
                <span className="message-role">
                  {message.role === "assistant" ? "Assistant" : "You"}
                </span>
                <p>{message.content}</p>
              </article>
            ))}

            {answering ? (
              <article className="message assistant pending" aria-live="polite">
                <span className="message-role">Assistant</span>
                <p>Reading the extracted document and preparing an answer...</p>
              </article>
            ) : null}
          </div>

          {chatError ? (
            <div className="notice error" role="alert">
              {chatError}
            </div>
          ) : null}

          <form onSubmit={handleChatSubmit} className="chat-form">
            <label htmlFor="question" className="sr-only">
              Ask a question about the PDF
            </label>
            <textarea
              id="question"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={4}
              placeholder="Ask for a summary, dates, obligations, totals, or exact clauses from the uploaded PDF."
              disabled={!documentInfo || answering}
            />
            <button type="submit" disabled={!canAskQuestion}>
              {answering ? "Waiting for answer..." : "Send question"}
            </button>
          </form>
        </article>
      </section>
    </main>
  );
}

async function readJson(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return null;
  }

  return response.json();
}

function getApiErrorMessage(payload, fallback) {
  if (!payload) {
    return fallback;
  }

  if (typeof payload.error === "string") {
    return payload.error;
  }

  if (payload.error?.message) {
    return payload.error.message;
  }

  return fallback;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) {
    return "Unknown";
  }

  return new Date(value).toLocaleString();
}

export default App;
