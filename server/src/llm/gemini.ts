import type { LlmGenerateParams, LlmGenerateResult, LlmProvider } from './types.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

interface GeminiCandidate {
  content?: {
    parts?: Array<{ text?: string }>;
  };
  finishReason?: string;
}

interface GeminiResponse {
  candidates?: GeminiCandidate[];
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export class GeminiLlmProvider implements LlmProvider {
  readonly id = 'gemini' as const;
  readonly displayName = 'Google Gemini';
  readonly defaultModel = 'gemini-2.5-flash';
  readonly suggestedModels = [
    'gemini-4-hydrogen',
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
  ];

  async generateReply(params: LlmGenerateParams): Promise<LlmGenerateResult> {
    const model = params.model.trim() || this.defaultModel;
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

    const contents = [
      ...params.history.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
      {
        role: 'user',
        parts: [{ text: params.userMessage }],
      },
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: 0.3,
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as GeminiResponse;

    if (!res.ok || data.error) {
      throw new Error(
        data.error?.message || `Gemini API request failed with status ${res.status}`
      );
    }

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }

    return {
      reply: text,
      provider: this.id,
      model,
    };
  }

  async testConnection(
    apiKey: string,
    model: string
  ): Promise<{ ok: boolean; message: string }> {
    const targetModel = model.trim() || this.defaultModel;
    const result = await this.generateReply({
      apiKey,
      model: targetModel,
      systemPrompt: 'Reply with exactly: OK',
      history: [],
      userMessage: 'Ping',
    });
    return {
      ok: true,
      message: `Connected to ${result.model} (${result.reply.slice(0, 40)})`,
    };
  }
}
