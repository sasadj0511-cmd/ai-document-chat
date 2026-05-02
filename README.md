# AI Document Chat MVP

This project is a Vite + React frontend with an Express backend that lets you upload a PDF, extract its text in Node.js, keep that text in memory, and chat with it through the OpenAI API.

## What It Does

- Uploads a PDF through the frontend
- Accepts only PDF files up to 10MB
- Extracts text from the PDF with `pdf-parse`
- Stores extracted text in memory on the Express server
- Sends grounded chat questions to OpenAI through `/api/chat`
- Shows upload status, chat loading state, errors, and full chat history in the UI

## Tech Stack

- React
- Vite
- Express
- Multer
- pdf-parse
- OpenAI Node SDK

## Environment Variables

Create a local `.env` file from `.env.example`:

```env
OPENAI_API_KEY=your_openai_api_key_here
```

## Install

```bash
npm install
```

## Run The App

Start backend and frontend together:

```bash
npm start
```

Or run them separately:

```bash
npm run server
npm run dev
```

Frontend:

- [http://localhost:5173](http://localhost:5173)

Backend:

- [http://localhost:3001](http://localhost:3001)

## API Endpoints

### `POST /api/upload`

Upload a PDF file using multipart form data.

Form field:

- `document`

Success response:

```json
{
  "documentId": "uuid",
  "filename": "contract.pdf",
  "uploadedAt": "2026-05-02T12:00:00.000Z",
  "characters": 15324,
  "preview": "First extracted text snippet..."
}
```

### `POST /api/chat`

Send a question tied to an uploaded document.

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

Response body:

```json
{
  "answer": "The payment deadline is 30 days after invoice receipt.",
  "documentId": "uuid",
  "filename": "contract.pdf"
}
```

## Notes

- The current MVP stores documents in memory only, so uploaded PDFs are lost on server restart.
- `.env` is ignored by Git and should never be committed.
- If you add `pdf-parse` after cloning, make sure `npm install` runs before starting the server.
