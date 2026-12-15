import { z } from 'zod';
import type {
  FurnishLineRequest,
  FurnishLineResponse,
  FurnishingStyle,
} from '../../../shared/types.js';
import {
  type AIProvider,
  AIProviderError,
  extractJsonObject,
} from './provider.js';

const FurnishResponseSchema = z.object({
  changed: z.boolean(),
  furnishedText: z.string(),
  blockType: z
    .enum([
      'paragraph',
      'heading1',
      'heading2',
      'heading3',
      'bulletItem',
      'orderedItem',
      'taskItem',
    ])
    .default('paragraph'),
  reason: z.string().optional(),
});

const STYLE_INSTRUCTIONS: Record<FurnishingStyle, string> = {
  balanced:
    'Produce clear, natural, well-punctuated prose. Keep the user voice intact.',
  concise:
    'Prefer tight, crisp sentences with minimal filler while keeping every fact.',
  professional:
    'Polish into clean, workplace-ready language without sounding stiff or verbose.',
};

export class FurnishingService {
  constructor(private readonly provider: AIProvider) {}

  async furnishLine(req: FurnishLineRequest): Promise<FurnishLineResponse> {
    const trimmed = req.line.trim();
    // Do not waste API calls on empty or 1-2 character fragments
    if (trimmed.length < 3) {
      return {
        changed: false,
        furnishedText: req.line,
        blockType: this.mapInputBlockType(req.blockType),
      };
    }

    const style: FurnishingStyle = req.style ?? 'balanced';
    const intelligentFormatting = req.intelligentFormatting !== false;

    const systemPrompt = [
      'You are an invisible real-time writing refiner embedded inside a minimalist notes editor.',
      'Your job is to lightly polish a SINGLE completed line of text the user just typed.',
      '',
      'STRICT RULES:',
      '1. Fix grammar, spelling, capitalization, punctuation, and awkward phrasing.',
      '2. Preserve 100% of the original meaning, names, numbers, dates, deadlines, URLs, and technical terms.',
      '3. NEVER invent facts, assumptions, or extra sentences.',
      '4. NEVER expand simple sentences unnecessarily.',
      '5. If the line is already well-written, grammatically correct, and clear, return changed=false and the exact original text.',
      `6. Style preference: ${STYLE_INSTRUCTIONS[style]}`,
      intelligentFormatting
        ? '7. Intelligent formatting: Only when clearly appropriate, choose blockType from: "paragraph", "heading1", "heading2", "heading3", "bulletItem", "orderedItem", "taskItem". Use "taskItem" for explicit action items/todos, "heading2" for clear section titles, "bulletItem"/"orderedItem" when the line is clearly a list item or continues a list. Do NOT force headings or bullets onto ordinary sentences. Strip leading markdown symbols like "-", "*", "1.", "[]" from furnishedText when choosing a list/task blockType.'
        : '7. Keep blockType as the current block type without converting to headings or lists.',
      '',
      'Respond ONLY with valid JSON matching:',
      '{"changed": boolean, "furnishedText": string, "blockType": "paragraph"|"heading1"|"heading2"|"heading3"|"bulletItem"|"orderedItem"|"taskItem"}',
    ].join('\n');

    const contextParts: string[] = [];
    if (req.noteTitle?.trim()) {
      contextParts.push(`Note title: ${req.noteTitle.trim()}`);
    }
    if (req.contextBefore && req.contextBefore.length > 0) {
      contextParts.push(
        `Preceding lines:\n${req.contextBefore.slice(-3).join('\n')}`
      );
    }
    if (req.contextAfter && req.contextAfter.length > 0) {
      contextParts.push(
        `Following lines:\n${req.contextAfter.slice(0, 2).join('\n')}`
      );
    }

    const userPrompt = [
      contextParts.length > 0 ? contextParts.join('\n\n') : '',
      `Current block type: ${req.blockType}`,
      `Line to refine:\n${trimmed}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const raw = await this.provider.complete({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.15,
      // The budget includes reasoning tokens on native reasoning models, so
      // leave ample headroom for a small visible JSON response.
      maxTokens: Math.min(3200, Math.max(1600, Math.ceil(trimmed.length * 2.5))),
      responseFormatJson: true,
    });

    try {
      const jsonStr = extractJsonObject(raw);
      const parsed = FurnishResponseSchema.parse(JSON.parse(jsonStr));
      const finalText = parsed.furnishedText.trim();

      if (!finalText) {
        return {
          changed: false,
          furnishedText: trimmed,
          blockType: this.mapInputBlockType(req.blockType),
        };
      }

      const defaultType = this.mapInputBlockType(req.blockType);
      const effectiveBlockType = intelligentFormatting
        ? parsed.blockType
        : defaultType;
      const actuallyChanged =
        finalText !== trimmed || effectiveBlockType !== defaultType;

      return {
        changed: parsed.changed && actuallyChanged,
        furnishedText: actuallyChanged ? finalText : trimmed,
        blockType: effectiveBlockType,
        reason: parsed.reason,
      };
    } catch {
      throw new AIProviderError(
        'INVALID_RESPONSE',
        'AI furnishing returned an unreadable response.',
        502
      );
    }
  }

  private mapInputBlockType(
    input: FurnishLineRequest['blockType']
  ): FurnishLineResponse['blockType'] {
    switch (input) {
      case 'heading':
        return 'heading2';
      case 'listItem':
        return 'bulletItem';
      case 'taskItem':
        return 'taskItem';
      default:
        return 'paragraph';
    }
  }
}
