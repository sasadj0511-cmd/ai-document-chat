# AI Document Processing MVP

Production-ready MVP for uploading a PDF, extracting its text on the server, and asking grounded questions about the document through OpenAI.

## Project Structure

```text
invoice-erp-demo/
├─ src/
│  ├─ App.jsx          # Upload + chat UI
│  ├─ App.css          # Product UI styling
│  ├─ main.jsx         # React entry
│  └─ index.css        # Global styles
├─ public/             # Static assets
├─ server.js           # Express API + production static serving
├─ vite.config.js      # Vite build config + dev proxy to /api
├─ package.json        # Scripts and dependencies
└─ .env.example        # Required environment variables
```

Repository note:

- The Git repo root is one level above this app folder.
- The Render blueprint lives at [render.yaml](/C:/Users/PC/Documents/New%20project/render.yaml) and points Render to `invoice-erp-demo` with `rootDir`.

## Architecture

- Frontend: React + Vite single-page app.
- Backend: Express server with two API endpoints:
  - `POST /api/upload` validates and parses a PDF in memory.
  - `POST /api/chat` sends grounded questions to OpenAI using extracted text.
- Production hosting: Express serves the Vite `dist/` build and handles SPA fallback for non-API routes.
- Storage model: document text is kept in memory for MVP simplicity.

## What Was Fixed

- Connected the frontend to the real backend API instead of shipping a disconnected demo screen.
- Standardized API errors into a frontend-friendly JSON shape with message, code, and request id.
- Added safer PDF validation with extension, MIME, size, and PDF signature checks.
- Ensured Express serves the Vite production build and uses `process.env.PORT || 3001`.
- Added production-oriented server behavior: disabled `x-powered-by`, conditional CORS, JSON error handling, and safer 5xx responses.
- Added clear upload/chat loading and error states in the UI.
- Updated Render deployment config for the actual repo layout.

## Environment Variables

Copy `.env.example` to `.env` locally.

```env
NODE_ENV=development
PORT=3001
OPENAI_API_KEY=your_openai_api_key_here
OPENAI_MODEL=gpt-4.1-mini
```

Optional:

- `CORS_ORIGIN` for cross-origin local setups.

## Local Development

Install dependencies:

```bash
npm install
```

Run the API server:

```bash
npm run server
```

Run the Vite frontend in another terminal:

```bash
npm run dev
```

Local URLs:

- Frontend: [http://localhost:5173](http://localhost:5173)
- Backend: [http://localhost:3001](http://localhost:3001)

The Vite dev server proxies `/api` requests to the Express server.

## Production Build

Build the frontend:

```bash
npm run build
```

Start the production server:

```bash
npm start
```

Express will serve the built frontend from `dist/`.

## API Contract

### `GET /api/health`

Returns service status.

### `POST /api/upload`

Multipart form-data field:

- `document`

Success example:

```json
{
  "documentId": "uuid",
  "filename": "contract.pdf",
  "uploadedAt": "2026-05-09T12:00:00.000Z",
  "characters": 15324,
  "preview": "First extracted text snippet..."
}
```

### `POST /api/chat`

Request body:

```json
{
  "documentId": "uuid",
  "message": "What is the payment deadline?",
  "history": [
    { "role": "assistant", "content": "Loaded contract.pdf. Ask anything about this PDF." },
    { "role": "user", "content": "Summarize the agreement." }
  ]
}
```

Success example:

```json
{
  "answer": "The payment deadline is 30 days after invoice receipt.",
  "documentId": "uuid",
  "filename": "contract.pdf"
}
```

Error example:

```json
{
  "error": {
    "message": "PDF must be 10MB or smaller.",
    "code": "FILE_TOO_LARGE",
    "requestId": "uuid"
  }
}
```

## Render Deployment

For this repository layout:

1. Push the whole repository to GitHub.
2. Create a new Render Blueprint or Web Service from the repo.
3. Render will use [render.yaml](/C:/Users/PC/Documents/New%20project/render.yaml).
4. Add `OPENAI_API_KEY` in Render environment variables.

Build and start commands used by Render:

- `npm install && npm run build`
- `npm start`

## MVP Constraints

- Uploaded documents live only in server memory and are lost on restart.
- OCR is not included, so image-only PDFs may fail text extraction.
- There is no persistent auth, database, or file storage yet.

## Showcase Notes

- The landing screen is now suitable for GitHub screenshots and a live demo.
- Health check and production routing are in place for Render.
- Error states are user-readable instead of raw server failures.
