import crypto from 'node:crypto';
import { z } from 'zod';
import type {
  Task,
  TaskAssistProposedCreate,
  TaskAssistResponse,
} from '../../../shared/types.js';
import type { TasksRepository } from '../db/tasksRepo.js';
import {
  type AIProvider,
  AIProviderError,
  extractJsonObject,
} from './provider.js';

const PriorityEnum = z.enum(['low', 'medium', 'high', 'urgent']);
const StatusEnum = z.enum(['todo', 'in_progress', 'completed']);

const SubtaskProposalSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  priority: PriorityEnum.optional(),
  dueDate: z.string().nullable().optional(),
});

const ProposedCreateSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().default(''),
  priority: PriorityEnum.optional().default('medium'),
  status: StatusEnum.optional().default('todo'),
  dueDate: z.string().nullable().optional().default(null),
  category: z.string().optional().default('General'),
  parentTaskId: z.string().nullable().optional().default(null),
  subtasks: z.array(SubtaskProposalSchema).optional().default([]),
});

const ProposedUpdateSchema = z.object({
  taskId: z.string().min(1),
  changes: z.object({
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    priority: PriorityEnum.optional(),
    status: StatusEnum.optional(),
    dueDate: z.string().nullable().optional(),
    category: z.string().optional(),
  }),
});

const ProposedDeleteSchema = z.object({
  taskId: z.string().min(1),
});

const HighlightSchema = z.object({
  taskId: z.string().min(1),
  title: z.string().min(1),
  reason: z.string().min(1),
});

const RawTaskAssistSchema = z.object({
  intent: z.enum([
    'create_single',
    'create_multiple',
    'update',
    'delete',
    'summarize',
    'prioritize',
    'answer',
  ]),
  message: z.string().min(1),
  creates: z.array(ProposedCreateSchema).optional().default([]),
  updates: z.array(ProposedUpdateSchema).optional().default([]),
  deletes: z.array(ProposedDeleteSchema).optional().default([]),
  highlights: z.array(HighlightSchema).optional().default([]),
});

export class TaskAssistantService {
  constructor(
    private readonly provider: AIProvider,
    private readonly tasksRepo: TasksRepository
  ) {}

  async processPrompt(prompt: string): Promise<TaskAssistResponse> {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      throw new AIProviderError(
        'INVALID_RESPONSE',
        'Please enter a task instruction.',
        400
      );
    }

    const existingTasks = this.tasksRepo.list({ view: 'all' });
    const taskMap = new Map<string, Task>();
    for (const t of existingTasks) {
      taskMap.set(t.id, t);
      for (const st of t.subtasks ?? []) {
        taskMap.set(st.id, st);
      }
    }

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });

    const compactTasks = existingTasks.slice(0, 60).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      category: t.category,
      subtaskCount: t.subtasks?.length ?? 0,
    }));

    const systemPrompt = [
      'You are an intelligent task management assistant inside Folio.',
      `Current local date: ${todayIso} (${weekday}). Resolve relative dates like "tomorrow", "by Friday", or "next 7 days" into exact YYYY-MM-DD dates.`,
      '',
      'You can:',
      '- Create a single task (intent: "create_single", 1 item in creates with no subtasks).',
      '- Create multiple tasks, study plans, goal breakdowns, or subtasks (intent: "create_multiple"). When adding subtasks to an existing task, set parentTaskId to that existing task ID.',
      '- Edit, prioritize, update status, or mark existing tasks complete (intent: "update", list taskId + changes).',
      '- Delete existing tasks ONLY when explicitly requested (intent: "delete", list taskId).',
      '- Summarize pending/overdue/week tasks or suggest priorities (intent: "summarize" or "prioritize", populate highlights with real taskIds and concise reasons).',
      '',
      'STRICT RULES:',
      '1. Only reference taskId values that actually exist in the provided Existing Tasks JSON.',
      '2. Priorities must be one of: "low", "medium", "high", "urgent".',
      '3. Statuses must be one of: "todo", "in_progress", "completed".',
      '4. Due dates must be "YYYY-MM-DD" or null.',
      '5. Keep message concise, clear, and factual. Never claim tasks are already saved when returning multiple proposed creates, updates, or deletes — say you have prepared a preview for confirmation.',
      '',
      'Respond ONLY with valid JSON matching:',
      '{',
      '  "intent": "create_single"|"create_multiple"|"update"|"delete"|"summarize"|"prioritize"|"answer",',
      '  "message": string,',
      '  "creates": [{ "title": string, "description": string, "priority": "low"|"medium"|"high"|"urgent", "status": "todo"|"in_progress"|"completed", "dueDate": "YYYY-MM-DD"|null, "category": string, "parentTaskId": string|null, "subtasks": [{ "title": string, "description": string, "priority": "low"|"medium"|"high"|"urgent", "dueDate": "YYYY-MM-DD"|null }] }],',
      '  "updates": [{ "taskId": string, "changes": { "title"?: string, "description"?: string, "priority"?: string, "status"?: string, "dueDate"?: string|null, "category"?: string } }],',
      '  "deletes": [{ "taskId": string }],',
      '  "highlights": [{ "taskId": string, "title": string, "reason": string }]',
      '}',
    ].join('\n');

    const userPrompt = [
      `Existing Tasks (${compactTasks.length}):`,
      JSON.stringify(compactTasks),
      '',
      `User Request: ${cleanPrompt}`,
    ].join('\n');

    const raw = await this.provider.complete({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      // The budget includes reasoning tokens on native reasoning models.
      maxTokens: 4096,
      responseFormatJson: true,
    });

    let parsed: z.infer<typeof RawTaskAssistSchema>;
    try {
      const jsonStr = extractJsonObject(raw);
      parsed = RawTaskAssistSchema.parse(JSON.parse(jsonStr));
    } catch {
      throw new AIProviderError(
        'INVALID_RESPONSE',
        'Task assistant returned an invalid structured response. Please rephrase and try again.',
        502
      );
    }

    // Frictionless single-task creation: save directly and confirm only after DB write succeeds
    if (
      parsed.intent === 'create_single' &&
      parsed.creates.length === 1 &&
      parsed.creates[0].subtasks.length === 0 &&
      parsed.updates.length === 0 &&
      parsed.deletes.length === 0
    ) {
      const item = parsed.creates[0];
      const validParentId =
        item.parentTaskId && taskMap.has(item.parentTaskId)
          ? item.parentTaskId
          : null;

      const created = this.tasksRepo.create({
        title: item.title,
        description: item.description,
        priority: item.priority,
        status: item.status,
        dueDate: item.dueDate,
        category: item.category,
        parentId: validParentId,
      });

      return {
        intent: 'create_single',
        message: `Created "${created.title}"${created.dueDate ? ` (due ${created.dueDate})` : ''}.`,
        requiresConfirmation: false,
        createdTask: created,
      };
    }

    // Multi-task creations, subtasks, updates, or deletes: return validated preview for user confirmation
    const proposedCreates: TaskAssistProposedCreate[] = parsed.creates.map(
      (c) => ({
        tempId: crypto.randomUUID(),
        title: c.title,
        description: c.description,
        priority: c.priority,
        status: c.status,
        dueDate: c.dueDate ?? null,
        category: c.category || 'General',
        parentTaskId:
          c.parentTaskId && taskMap.has(c.parentTaskId) ? c.parentTaskId : null,
        subtasks: c.subtasks,
      })
    );

    const proposedUpdates = parsed.updates
      .filter((u) => taskMap.has(u.taskId))
      .map((u) => ({
        taskId: u.taskId,
        taskTitle: taskMap.get(u.taskId)!.title,
        changes: u.changes,
      }));

    const proposedDeletes = parsed.deletes
      .filter((d) => taskMap.has(d.taskId))
      .map((d) => ({
        taskId: d.taskId,
        taskTitle: taskMap.get(d.taskId)!.title,
      }));

    const hasMutations =
      proposedCreates.length > 0 ||
      proposedUpdates.length > 0 ||
      proposedDeletes.length > 0;

    return {
      intent: parsed.intent,
      message: parsed.message,
      requiresConfirmation: hasMutations,
      proposedCreates: proposedCreates.length > 0 ? proposedCreates : undefined,
      proposedUpdates: proposedUpdates.length > 0 ? proposedUpdates : undefined,
      proposedDeletes: proposedDeletes.length > 0 ? proposedDeletes : undefined,
      highlights: parsed.highlights.length > 0 ? parsed.highlights : undefined,
    };
  }
}
