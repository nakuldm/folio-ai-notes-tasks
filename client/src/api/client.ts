import type {
  AIStatusResponse,
  CreateNoteInput,
  CreateTaskInput,
  FurnishLineRequest,
  FurnishLineResponse,
  GlobalSearchResults,
  Note,
  NoteAssistRequest,
  Preferences,
  Task,
  TaskAssistResponse,
  TaskPriority,
  TaskStatus,
  TaskView,
  UpdateNoteInput,
  UpdateTaskInput,
} from '../../../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.code
    );
  }
  return data as T;
}

export const api = {
  // Notes
  async listNotes(params?: {
    folder?: string;
    tag?: string;
    search?: string;
    archived?: boolean;
    sortBy?: 'updatedAt' | 'createdAt';
    limit?: number;
  }): Promise<Note[]> {
    const qs = new URLSearchParams();
    if (params?.folder && params.folder !== 'All') qs.set('folder', params.folder);
    if (params?.tag) qs.set('tag', params.tag);
    if (params?.search) qs.set('search', params.search);
    if (typeof params?.archived === 'boolean')
      qs.set('archived', String(params.archived));
    if (params?.sortBy) qs.set('sortBy', params.sortBy);
    if (params?.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    const res = await request<{ notes: Note[] }>(
      `/api/notes${query ? `?${query}` : ''}`
    );
    return res.notes;
  },

  async getNotesMeta(): Promise<{ folders: string[]; tags: string[] }> {
    return request<{ folders: string[]; tags: string[] }>('/api/notes/meta');
  },

  async createFolder(name: string): Promise<string[]> {
    const res = await request<{ folders: string[] }>('/api/notes/folders', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return res.folders;
  },

  async deleteFolder(name: string): Promise<string[]> {
    const res = await request<{ folders: string[] }>(
      `/api/notes/folders/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    );
    return res.folders;
  },

  async createNote(input: CreateNoteInput = {}): Promise<Note> {
    const res = await request<{ note: Note }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.note;
  },

  async updateNote(id: string, input: UpdateNoteInput): Promise<Note> {
    const res = await request<{ note: Note }>(`/api/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.note;
  },

  async deleteNote(id: string): Promise<void> {
    await request<void>(`/api/notes/${id}`, { method: 'DELETE' });
  },

  // Tasks
  async listTasks(params?: {
    view?: TaskView;
    priority?: TaskPriority;
    status?: TaskStatus;
    category?: string;
    search?: string;
    sortBy?: 'dueDate' | 'priority' | 'createdAt' | 'updatedAt';
  }): Promise<Task[]> {
    const qs = new URLSearchParams();
    if (params?.view) qs.set('view', params.view);
    if (params?.priority) qs.set('priority', params.priority);
    if (params?.status) qs.set('status', params.status);
    if (params?.category && params.category !== 'All')
      qs.set('category', params.category);
    if (params?.search) qs.set('search', params.search);
    if (params?.sortBy) qs.set('sortBy', params.sortBy);
    const query = qs.toString();
    const res = await request<{ tasks: Task[] }>(
      `/api/tasks${query ? `?${query}` : ''}`
    );
    return res.tasks;
  },

  async getTaskSummary(): Promise<{
    summary: {
      total: number;
      completed: number;
      inProgress: number;
      todo: number;
      dueToday: number;
      overdue: number;
    };
    categories: string[];
  }> {
    return request('/api/tasks/summary');
  },

  async createTask(input: CreateTaskInput): Promise<Task> {
    const res = await request<{ task: Task }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.task;
  },

  async updateTask(id: string, input: UpdateTaskInput): Promise<Task> {
    const res = await request<{ task: Task }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.task;
  },

  async deleteTask(id: string): Promise<void> {
    await request<void>(`/api/tasks/${id}`, { method: 'DELETE' });
  },

  async applyTaskBatch(payload: {
    creates?: Array<
      CreateTaskInput & {
        subtasks?: Array<{
          title: string;
          description?: string;
          priority?: TaskPriority;
          dueDate?: string | null;
        }>;
      }
    >;
    updates?: Array<{ taskId: string; changes: UpdateTaskInput }>;
    deletes?: string[];
  }): Promise<{ created: Task[]; updated: Task[]; deleted: string[] }> {
    return request('/api/tasks/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Preferences
  async getPreferences(): Promise<Preferences> {
    const res = await request<{ preferences: Preferences }>('/api/preferences');
    return res.preferences;
  },

  async updatePreferences(patch: Partial<Preferences>): Promise<Preferences> {
    const res = await request<{ preferences: Preferences }>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.preferences;
  },

  // Global search
  async globalSearch(query: string): Promise<GlobalSearchResults> {
    return request<GlobalSearchResults>(
      `/api/search?q=${encodeURIComponent(query)}`
    );
  },

  // AI
  async getAiStatus(verify = false): Promise<AIStatusResponse> {
    return request<AIStatusResponse>(
      `/api/ai/status${verify ? '?verify=true' : ''}`
    );
  },

  async furnishLine(
    payload: FurnishLineRequest,
    signal?: AbortSignal
  ): Promise<FurnishLineResponse> {
    return request<FurnishLineResponse>('/api/ai/furnish', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    });
  },

  async streamNoteAssist(
    payload: NoteAssistRequest,
    onChunk: (chunk: string) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const res = await fetch('/api/ai/note-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(
        data.error || `Note assistant failed (${res.status})`,
        res.status,
        data.code
      );
    }

    if (!res.body) {
      throw new ApiError('Stream unavailable.', 502);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        const event = JSON.parse(jsonStr) as {
          chunk?: string;
          done?: boolean;
          error?: string;
          code?: string;
        };
        if (event.error) {
          throw new ApiError(event.error, 502, event.code);
        }
        if (event.chunk) {
          onChunk(event.chunk);
        }
      }
    }
  },

  async taskAssist(prompt: string): Promise<TaskAssistResponse> {
    return request<TaskAssistResponse>('/api/ai/task-assist', {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    });
  },
};
