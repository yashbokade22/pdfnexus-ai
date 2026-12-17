import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '50mb' }));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('AI service API key is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('not configured')) {
    return {
      status: 400,
      message: 'AI service key is missing or invalid on the server.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'AI service rate or quota limit reached. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: msg || 'AI processing failed.' };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

interface PageChunk {
  page: number;
  text: string;
}

function buildDocumentContext(pages: PageChunk[], maxChars = 48000): string {
  if (!Array.isArray(pages) || pages.length === 0) return '';
  let combined = '';
  for (const p of pages) {
    const block = `\n--- [Page ${p.page}] ---\n${p.text.trim()}\n`;
    if (combined.length + block.length > maxChars) {
      combined += `\n[Remaining pages truncated for context window]`;
      break;
    }
    combined += block;
  }
  return combined.trim();
}

app.post('/api/ai/analyze', async (req, res) => {
  try {
    const {
      mode,
      documentName,
      pages,
      compareDocumentName,
      comparePages,
      targetLanguage,
      summaryDepth,
      customPrompt,
      fileBase64,
      fileMimeType,
    } = req.body as {
      mode:
        | 'summarize'
        | 'translate'
        | 'notes'
        | 'quiz'
        | 'explain'
        | 'tables'
        | 'compare'
        | 'ocr'
        | 'report';
      documentName?: string;
      pages?: PageChunk[];
      compareDocumentName?: string;
      comparePages?: PageChunk[];
      targetLanguage?: string;
      summaryDepth?: 'short' | 'detailed' | 'executive';
      customPrompt?: string;
      fileBase64?: string;
      fileMimeType?: string;
    };

    const ai = getAiClient();
    const docText = buildDocumentContext(pages ?? []);

    if (mode === 'ocr') {
      if (!fileBase64 || !fileMimeType) {
        return res.status(400).json({ error: 'An image or PDF file payload is required for AI OCR.' });
      }
      const mediaType = fileMimeType.startsWith('image/') ? 'image' : 'document';
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          {
            type: mediaType,
            mime_type: fileMimeType,
            data: fileBase64,
          },
          {
            type: 'text',
            text:
              customPrompt?.trim() ||
              'Extract all text, headings, and tabular data accurately from this document. Preserve logical reading order and format tables cleanly in Markdown.',
          },
        ],
        system_instruction:
          'You are an accurate OCR and document transcription specialist. Return clean, faithfully extracted text without fabricating missing words.',
        store: false,
      });

      return res.json({
        mode,
        output: interaction.output_text ?? '',
      });
    }

    if (!docText) {
      return res.status(400).json({
        error: 'No extractable text found in this document. Try using the AI OCR Assistant for scanned PDFs.',
      });
    }

    if (mode === 'quiz') {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Generate a 5-question multiple-choice comprehension quiz based strictly on the document "${documentName || 'Uploaded PDF'}". Include page references for each answer.\n\nDocument Content:\n${docText}`,
        system_instruction:
          'You are an academic assessment designer. Create accurate, well-grounded multiple-choice questions strictly from the provided document.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                    pageReference: { type: 'integer' },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation', 'pageReference'],
                },
              },
            },
            required: ['title', 'questions'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{"title":"Quiz","questions":[]}');
      return res.json({ mode, quiz: parsed });
    }

    if (mode === 'tables') {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Extract all structured tables or tabular datasets from "${documentName || 'Uploaded PDF'}".\n\nDocument Content:\n${docText}`,
        system_instruction:
          'You are a structured data extraction engine. Extract every table accurately into columns and string rows without omitting numeric figures.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              tables: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    pageReference: { type: 'integer' },
                    headers: { type: 'array', items: { type: 'string' } },
                    rows: {
                      type: 'array',
                      items: { type: 'array', items: { type: 'string' } },
                    },
                  },
                  required: ['name', 'pageReference', 'headers', 'rows'],
                },
              },
            },
            required: ['tables'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{"tables":[]}');
      return res.json({ mode, tables: parsed.tables ?? [] });
    }

    let prompt = '';
    let systemInstruction =
      'You are PDFNEXUS AI, a concise, accurate document intelligence assistant. Cite page numbers like [Page 1] wherever applicable.';

    switch (mode) {
      case 'summarize': {
        const depthDesc =
          summaryDepth === 'short'
            ? 'a concise 3-5 sentence executive overview plus 3 key takeaways'
            : summaryDepth === 'executive'
              ? 'an executive briefing with Key Findings, Metrics/Facts, Risks or Open Questions, and Recommended Actions'
              : 'a comprehensive section-by-section summary with clear headings, bullet points, and page references';
        prompt = `Provide ${depthDesc} for "${documentName || 'Document'}".\n\nDocument Content:\n${docText}`;
        break;
      }
      case 'translate': {
        const lang = targetLanguage || 'Spanish';
        prompt = `Translate the key sections and content of "${documentName || 'Document'}" naturally and accurately into ${lang}. Preserve headings, lists, and [Page X] markers.\n\nDocument Content:\n${docText}`;
        break;
      }
      case 'notes': {
        prompt = `Create clean, structured study and reference notes from "${documentName || 'Document'}". Organize by topic with key definitions, bulleted insights, and [Page X] references.\n\nDocument Content:\n${docText}`;
        break;
      }
      case 'explain': {
        prompt = `Explain the concepts, technical jargon, or complex clauses in "${documentName || 'Document'}" in clear, plain English so any reader can grasp them quickly. ${customPrompt ? `Focus especially on: ${customPrompt}` : ''}\n\nDocument Content:\n${docText}`;
        break;
      }
      case 'report': {
        prompt = `Generate a polished, structured professional report based on "${documentName || 'Document'}" including: 1. Executive Summary, 2. Core Data & Insights, 3. Critical Observations, and 4. Actionable Next Steps. ${customPrompt || ''}\n\nDocument Content:\n${docText}`;
        break;
      }
      case 'compare': {
        const docBText = buildDocumentContext(comparePages ?? [], 24000);
        const docAText = buildDocumentContext(pages ?? [], 24000);
        if (!docBText) {
          return res.status(400).json({ error: 'Please select or upload a second PDF to compare.' });
        }
        prompt = `Compare Document A ("${documentName || 'Document A'}") and Document B ("${compareDocumentName || 'Document B'}"). Highlight key similarities, factual/numeric differences, added or removed sections, and notable implications.\n\n=== DOCUMENT A ===\n${docAText}\n\n=== DOCUMENT B ===\n${docBText}`;
        systemInstruction =
          'You are a meticulous document comparison analyst. Present differences clearly in structured sections and Markdown comparison tables.';
        break;
      }
      default:
        return res.status(400).json({ error: `Unsupported AI mode: ${mode}` });
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
    });

    res.json({
      mode,
      output: interaction.output_text ?? '',
    });
  } catch (err) {
    console.error('AI Analyze Error:', err);
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { documentName, pages, history, message } = req.body as {
      documentName?: string;
      pages?: PageChunk[];
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      message: string;
    };

    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const docText = buildDocumentContext(pages ?? []);
    if (!docText) {
      return res.status(400).json({
        error: 'No readable text found in this PDF. Run AI OCR Assistant if this is a scanned document.',
      });
    }

    const ai = getAiClient();
    const historyTranscript = (history ?? [])
      .slice(-8)
      .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content}`)
      .join('\n\n');

    const prompt = `${historyTranscript ? `Conversation so far:\n${historyTranscript}\n\n` : ''}User Question: ${message.trim()}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: `You are PDFNEXUS AI, answering questions strictly grounded in the uploaded PDF "${documentName || 'Document'}". Cite relevant page numbers inline like [Page 2]. If the document does not contain the answer, state that clearly.\n\nDocument Context:\n${docText}`,
      store: false,
    });

    res.json({
      reply: interaction.output_text ?? 'I could not generate a response for that question.',
    });
  } catch (err) {
    console.error('AI Chat Error:', err);
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`PDFNEXUS AI server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
