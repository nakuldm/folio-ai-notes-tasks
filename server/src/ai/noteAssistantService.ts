import type {
  NoteAssistCommand,
  NoteAssistRequest,
} from '../../../shared/types.js';
import type { AIProvider } from './provider.js';

const COMMAND_PROMPTS: Record<NoteAssistCommand, string> = {
  summarize:
    'Write a concise, clear summary of this note capturing all key points without losing important facts, numbers, or dates.',
  organize:
    'Reorganize this note into a clean, logical structure with clear headings and grouped points. Preserve every important detail.',
  revision_notes:
    'Convert this note into concise, high-clarity revision/study notes with structured headings, key definitions, and bullet points.',
  explain:
    'Explain any complex or technical concepts in this note in clear, plain language while staying faithful to the note content.',
  key_takeaways:
    'Extract the most important key takeaways from this note as a clean, prioritized bullet list.',
  action_items:
    'Extract all concrete action items, next steps, owners, and deadlines mentioned in this note as a checklist (- [ ] item). Do not invent tasks that are not implied by the note.',
  checklist:
    'Convert the content of this note into a clean, actionable checklist using Markdown checkboxes (- [ ] item).',
  meeting_minutes:
    'Convert this note into structured meeting minutes with sections: Summary, Key Discussion Points, Decisions Made, and Action Items (only include sections supported by the note).',
  professional:
    'Rewrite this note in a polished, clear, professional tone while keeping all original facts, dates, and intent intact.',
  simplify:
    'Simplify the writing in this note so it is shorter, clearer, and easier to scan without removing essential information.',
};

export class NoteAssistantService {
  constructor(private readonly provider: AIProvider) {}

  streamCommand(
    req: NoteAssistRequest,
    signal?: AbortSignal
  ): AsyncGenerator<string, void, unknown> {
    const instruction = COMMAND_PROMPTS[req.command];
    const systemPrompt = [
      'You are a minimalist writing assistant inside a personal notes app.',
      'Format output using clean Markdown (headings ##, bullet lists -, numbered lists 1., checkboxes - [ ], bold for key terms).',
      'Do not add conversational preamble like "Sure, here is..." or closing filler. Output only the transformed note content.',
      'Never invent facts, names, dates, or numbers not present in the source note.',
    ].join('\n');

    const userPrompt = [
      `Task: ${instruction}`,
      req.customPrompt?.trim()
        ? `Additional guidance: ${req.customPrompt.trim()}`
        : '',
      `Note Title: ${req.noteTitle || 'Untitled Note'}`,
      `Note Content:\n${req.noteContent.trim() || '(empty note)'}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    return this.provider.stream({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      // The budget includes reasoning tokens on native reasoning models.
      maxTokens: 4096,
      signal,
    });
  }
}
