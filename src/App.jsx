import { useState } from "react";
import "./App.css";

const API_BASE_URL = "http://localhost:3001";
const SUGGESTED_QUESTIONS = [
  "Summarize this document in five bullet points.",
  "What are the key dates mentioned in the PDF?",
  "List the most important obligations or action items.",
];

function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [documentMeta, setDocumentMeta] = useState(null);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [uploading, setUploading] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [error, setError] = useState("");

  const canUpload = selectedFile && !uploading;
  const canChat = documentMeta && question.trim() && !chatting;
  let statusLabel = "Upload a PDF to start chatting.";

  if (uploading) {
    statusLabel = "Uploading and extracting text...";
  } else if (chatting) {
    statusLabel = "Thinking about your document...";
  } else if (documentMeta) {
    statusLabel = `Ready to chat with ${documentMeta.filename}`;
  }

  async function handleUpload(event) {
    event.preventDefault();

    if (!selectedFile) {
      setError("Choose a PDF file first.");
      return;
    }

    setUploading(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("document", selectedFile);

      const response = await fetch(`${API_BASE_URL}/api/upload`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      setDocumentMeta(data);
      setMessages([
        {
          role: "assistant",
          content: `Loaded ${data.filename}. Ask anything about this PDF.`,
        },
      ]);
      setQuestion("");
    } catch (uploadError) {
      setDocumentMeta(null);
      setMessages([]);
      setError(uploadError instanceof Error ? uploadError.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleAsk(event) {
    event.preventDefault();

    const trimmedQuestion = question.trim();

    if (!documentMeta) {
      setError("Upload a PDF before chatting.");
      return;
    }

    if (!trimmedQuestion) {
      setError("Enter a question for the document.");
      return;
    }

    const nextMessages = [...messages, { role: "user", content: trimmedQuestion }];

    setMessages(nextMessages);
    setQuestion("");
    setChatting(true);
    setError("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          documentId: documentMeta.documentId,
          message: trimmedQuestion,
          history: nextMessages
            .filter((entry) => entry.role === "user" || entry.role === "assistant")
            .map((entry) => ({
              role: entry.role,
              content: entry.content,
            })),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Chat request failed.");
      }

      setMessages((currentMessages) => [
        ...currentMessages,
        {
          role: "assistant",
          content: data.answer,
        },
      ]);
    } catch (chatError) {
      setMessages(messages);
      setQuestion(trimmedQuestion);
      setError(chatError instanceof Error ? chatError.message : "Chat request failed.");
    } finally {
      setChatting(false);
    }
  }

  function handleSuggestedQuestion(nextQuestion) {
    setQuestion(nextQuestion);
    setError("");
  }

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">AI DOCUMENT CHAT</p>
          <h1>Upload a PDF and talk to it like a teammate.</h1>
          <p className="hero-text">
            This MVP extracts text from a PDF on the Node.js backend, stores it in memory, and
            uses OpenAI to answer grounded questions about the uploaded document.
          </p>
        </div>

        <div className="status-card">
          <span className="status-dot" />
          <span>{statusLabel}</span>
        </div>
      </section>

      <section className="workspace-grid">
        <article className="panel">
          <div className="panel-header">
            <h2>1. Upload document</h2>
            <p>PDF only, up to 10MB.</p>
          </div>

          <form className="stack" onSubmit={handleUpload}>
            <label className="upload-dropzone" htmlFor="document-upload">
              <input
                id="document-upload"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => {
                  const nextFile = event.target.files?.[0] ?? null;
                  setSelectedFile(nextFile);
                  setError("");
                }}
              />
              <span className="upload-title">
                {selectedFile ? selectedFile.name : "Choose a PDF file"}
              </span>
              <span className="upload-subtitle">
                {selectedFile
                  ? `${Math.max(selectedFile.size / 1024 / 1024, 0.01).toFixed(2)} MB selected`
                  : "Drag-and-drop is optional; click to browse works great."}
              </span>
            </label>

            <button className="primary-button" type="submit" disabled={!canUpload}>
              {uploading ? "Uploading..." : "Upload PDF"}
            </button>
          </form>

          {documentMeta ? (
            <div className="document-card">
              <div className="document-row">
                <span>File</span>
                <strong>{documentMeta.filename}</strong>
              </div>
              <div className="document-row">
                <span>Characters extracted</span>
                <strong>{documentMeta.characters?.toLocaleString?.() ?? documentMeta.characters}</strong>
              </div>
              <div className="document-preview">
                <span>Preview</span>
                <p>{documentMeta.preview}</p>
              </div>
            </div>
          ) : null}
        </article>

        <article className="panel">
          <div className="panel-header">
            <h2>2. Chat with document</h2>
            <p>Ask questions, summaries, action items, dates, or clause clarifications.</p>
          </div>

          <div className="suggestion-row">
            {SUGGESTED_QUESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="chip-button"
                onClick={() => handleSuggestedQuestion(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>

          <div className="chat-thread" aria-live="polite">
            {messages.length === 0 ? (
              <div className="empty-state">
                <h3>No conversation yet</h3>
                <p>Upload a PDF, then ask the first question to start the chat history.</p>
              </div>
            ) : (
              messages.map((message, index) => (
                <article
                  key={`${message.role}-${index}`}
                  className={`message-bubble ${message.role === "user" ? "user" : "assistant"}`}
                >
                  <span className="message-role">
                    {message.role === "user" ? "You" : "Assistant"}
                  </span>
                  <p>{message.content}</p>
                </article>
              ))
            )}
          </div>

          <form className="chat-form" onSubmit={handleAsk}>
            <textarea
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                setError("");
              }}
              placeholder="Ask a question about the uploaded PDF..."
              rows={4}
            />
            <button className="primary-button" type="submit" disabled={!canChat}>
              {chatting ? "Sending..." : "Send question"}
            </button>
          </form>
        </article>
      </section>

      {error ? (
        <aside className="error-banner" role="alert">
          {error}
        </aside>
      ) : null}
    </main>
  );
}

export default App;
