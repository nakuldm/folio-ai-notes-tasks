export type ThemeMode = 'light' | 'dark' | 'system';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'completed';
export type TaskView = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';

export type FurnishingStyle = 'balanced' | 'concise' | 'professional';

export interface Note {
  id: string;
  title: string;
  content: string; // TipTap HTML content
  plainText: string; // Extracted plain text for search & context
  folder: string;
  tags: string[];
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNoteInput {
  title?: string;
  content?: string;
  plainText?: string;
  folder?: string;
  tags?: string[];
  pinned?: boolean;
  archived?: boolean;
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  plainText?: string;
  folder?: string;
  tags?: string[];
  pinned?: boolean;
  archived?: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null; // ISO date string YYYY-MM-DD or full ISO timestamp
  category: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  subtasks?: Task[];
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  category?: string;
  parentId?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  category?: string;
  parentId?: string | null;
}

export interface Preferences {
  theme: ThemeMode;
  autoFurnishEnabled: boolean;
  furnishDebounceMs: number;
  furnishStyle: FurnishingStyle;
  intelligentFormatting: boolean;
  editorFontSize: 'small' | 'medium' | 'large';
  editorLineHeight: 'compact' | 'comfortable' | 'relaxed';
  spellcheckEnabled: boolean;
  autosaveIntervalMs: number;
  defaultView: 'home' | 'notes' | 'tasks';
  remindersEnabled: boolean;
}

export interface FurnishLineRequest {
  line: string;
  blockType: 'paragraph' | 'heading' | 'listItem' | 'taskItem';
  noteTitle?: string;
  contextBefore?: string[];
  contextAfter?: string[];
  style?: FurnishingStyle;
  intelligentFormatting?: boolean;
}

export type FurnishedBlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletItem'
  | 'orderedItem'
  | 'taskItem';

export interface FurnishLineResponse {
  changed: boolean;
  furnishedText: string;
  blockType: FurnishedBlockType;
  reason?: string;
}

export type NoteAssistCommand =
  | 'summarize'
  | 'organize'
  | 'revision_notes'
  | 'explain'
  | 'key_takeaways'
  | 'action_items'
  | 'checklist'
  | 'meeting_minutes'
  | 'professional'
  | 'simplify';

export interface NoteAssistRequest {
  command: NoteAssistCommand;
  noteTitle: string;
  noteContent: string; // plain text or markdown-like text
  customPrompt?: string;
}

export interface TaskAssistProposedCreate {
  tempId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null;
  category: string;
  parentTaskId?: string | null;
  subtasks?: Array<{
    title: string;
    description?: string;
    priority?: TaskPriority;
    dueDate?: string | null;
  }>;
}

export interface TaskAssistProposedUpdate {
  taskId: string;
  taskTitle: string;
  changes: Partial<UpdateTaskInput>;
}

export interface TaskAssistProposedDelete {
  taskId: string;
  taskTitle: string;
}

export interface TaskAssistResponse {
  intent:
    | 'create_single'
    | 'create_multiple'
    | 'update'
    | 'delete'
    | 'summarize'
    | 'prioritize'
    | 'answer';
  message: string;
  requiresConfirmation: boolean;
  createdTask?: Task; // populated ONLY when actually saved to DB (create_single)
  proposedCreates?: TaskAssistProposedCreate[];
  proposedUpdates?: TaskAssistProposedUpdate[];
  proposedDeletes?: TaskAssistProposedDelete[];
  highlights?: Array<{
    taskId: string;
    title: string;
    reason: string;
  }>;
}

export interface AIStatusResponse {
  configured: boolean;
  connected: boolean;
  provider: string;
  model: string;
  baseUrl: string;
  error?: string;
  latencyMs?: number;
}

export interface GlobalSearchResults {
  notes: Note[];
  tasks: Task[];
}
