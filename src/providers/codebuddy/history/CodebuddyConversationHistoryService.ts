import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type {
  ProviderConversationHistoryService,
  ProviderHistoryPathContext,
} from '../../../core/providers/types';
import type { ChatMessage, ContentBlock, Conversation, ToolCallInfo } from '../../../core/types';

/**
 * CodeBuddy keeps the transcript next to the CLI, one JSONL per session:
 * `~/.codebuddy/projects/<cwd-slug>/<sessionId>.jsonl`. Codian only stores metadata, so without
 * this service a restored conversation renders empty — the provider transcript is never read.
 *
 * The directory slug encodes the working directory, and the encoding is easy to get wrong
 * (`d:\Documents\TNote` becomes `d-Documents-TNote`). Rather than reimplement it, look the file up
 * by session id across the project folders: the id is globally unique, so a match is unambiguous.
 */
const PROJECTS_DIR = path.join(os.homedir(), '.codebuddy', 'projects');

function findSessionFile(sessionId: string): string | null {
  const fileName = `${sessionId}.jsonl`;
  try {
    for (const entry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(PROJECTS_DIR, entry.name, fileName);
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    // No provider storage yet, or it is unreadable: nothing to hydrate.
  }
  return null;
}

/** Provider session ids this conversation has used, oldest first, recorded by the runtime. */
function readSessionChain(conversation: Conversation): string[] {
  const state = conversation.providerState as { sessionChain?: unknown } | undefined;
  const chain = state?.sessionChain;
  if (!Array.isArray(chain)) return [];
  return chain.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/**
 * Transcript files for a conversation, oldest first: chained sessions (when the CLI could not
 * resume and started fresh) then the current one. An id that has no file yet is skipped.
 */
function collectTranscriptFiles(conversation: Conversation): string[] {
  const sessionId = conversation.sessionId;
  if (!sessionId) return [];
  const files: string[] = [];
  for (const id of readSessionChain(conversation)) {
    const piece = findSessionFile(id);
    if (piece) files.push(piece);
  }
  const latest = findSessionFile(sessionId);
  if (latest && !files.includes(latest)) files.push(latest);
  return files;
}

function blockText(value: unknown): string {
  if (typeof value !== 'object' || value === null) return '';
  const text = (value as { text?: unknown }).text;
  return typeof text === 'string' ? text : '';
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(blockText).filter(Boolean).join('\n');
}

function parseArguments(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function outputText(output: unknown): string {
  if (typeof output === 'string') return output;
  if (typeof output === 'object' && output !== null) {
    const text = (output as { text?: unknown }).text;
    if (typeof text === 'string') return text;
    try {
      return JSON.stringify(output);
    } catch {
      return '';
    }
  }
  return '';
}

/** Reasoning text lives in `rawContent` as `{ type: 'reasoning_text', text }` blocks. */
function reasoningText(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (!Array.isArray(rawContent)) return '';
  return rawContent.map(blockText).filter(Boolean).join('\n');
}

/**
 * Rebuilds the full turn structure: reasoning, prose and tool calls in the order they happened.
 *
 * `contentBlocks` is what the renderer walks when it is present, so every piece has to be in it —
 * text included, otherwise the prose disappears. Thinking blocks and tool cards both render
 * collapsed (`isExpanded: false`), which keeps a long transcript readable while leaving the detail
 * one click away.
 */
export function parseTranscript(raw: string): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const toolCallsByCallId = new Map<string, ToolCallInfo>();
  let current: ChatMessage | null = null;

  const startAssistant = (timestamp: number): ChatMessage => {
    const message: ChatMessage = {
      id: `codebuddy-history-${messages.length}`,
      role: 'assistant',
      content: '',
      timestamp,
    };
    messages.push(message);
    current = message;
    return message;
  };

  /** Reasoning and tool calls can precede the prose of the same reply; keep them on one message. */
  const assistantFor = (timestamp: number): ChatMessage => (
    current?.role === 'assistant' ? current : startAssistant(timestamp)
  );

  /** Every block carries its transcript timestamp so a replayed group can report its own runtime. */
  const pushBlock = (message: ChatMessage, block: ContentBlock, at: number): void => {
    message.contentBlocks = [...(message.contentBlocks ?? []), { ...block, at }];
  };

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof record !== 'object' || record === null) continue;
    const entry = record as {
      id?: unknown;
      role?: unknown;
      type?: unknown;
      timestamp?: unknown;
      content?: unknown;
      rawContent?: unknown;
      arguments?: unknown;
      callId?: unknown;
      name?: unknown;
      output?: unknown;
      status?: unknown;
    };
    const timestamp = typeof entry.timestamp === 'number' ? entry.timestamp : Date.now();
    const entryId = typeof entry.id === 'string' ? entry.id : null;

    if (entry.type === 'message' && typeof entry.role === 'string') {
      const text = messageText(entry.content);
      if (!text.trim()) continue;
      if (entry.role === 'user') {
        const message: ChatMessage = {
          id: entryId ?? `codebuddy-history-${messages.length}`,
          role: 'user',
          content: text,
          contentBlocks: [{ type: 'text', content: text, at: timestamp }],
          timestamp,
        };
        messages.push(message);
        current = message;
        continue;
      }
      const target = assistantFor(timestamp);
      if (target.content.trim().length > 0) {
        const message: ChatMessage = {
          id: entryId ?? `codebuddy-history-${messages.length}`,
          role: 'assistant',
          content: text,
          contentBlocks: [{ type: 'text', content: text, at: timestamp }],
          timestamp,
        };
        messages.push(message);
        current = message;
        continue;
      }
      target.content = text;
      if (entryId) target.id = entryId;
      pushBlock(target, { type: 'text', content: text }, timestamp);
      continue;
    }

    if (entry.type === 'reasoning') {
      const text = reasoningText(entry.rawContent) || messageText(entry.content);
      if (!text.trim()) continue;
      pushBlock(assistantFor(timestamp), { type: 'thinking', content: text }, timestamp);
      continue;
    }

    if (entry.type === 'function_call') {
      const target = assistantFor(timestamp);
      const callId = typeof entry.callId === 'string'
        ? entry.callId
        : (entryId ?? `call-${toolCallsByCallId.size}`);
      const info: ToolCallInfo = {
        id: callId,
        name: typeof entry.name === 'string' ? entry.name : 'tool',
        input: parseArguments(entry.arguments),
        status: 'completed',
        isExpanded: false,
      };
      target.toolCalls = [...(target.toolCalls ?? []), info];
      pushBlock(target, { type: 'tool_use', toolId: callId }, timestamp);
      toolCallsByCallId.set(callId, info);
      continue;
    }

    if (entry.type === 'function_call_result') {
      const callId = typeof entry.callId === 'string' ? entry.callId : '';
      const info = toolCallsByCallId.get(callId);
      if (!info) continue;
      info.result = outputText(entry.output);
      info.status = entry.status === 'error' || entry.status === 'failed' ? 'error' : 'completed';
    }
  }

  return messages.filter(message => (
    message.content.trim().length > 0
    || (message.toolCalls?.length ?? 0) > 0
    || (message.contentBlocks?.length ?? 0) > 0
  ));
}

export interface CodebuddyHistoryMergeState {
  /** Index in conversation.messages where the first externally appended turn starts. */
  externalStart: number;
  /** User-message count when the external tail was last synchronized. */
  externalUsers: number;
}

function userMessageIndexes(messages: readonly ChatMessage[]): number[] {
  const indexes: number[] = [];
  messages.forEach((message, index) => {
    if (message.role === 'user') indexes.push(index);
  });
  return indexes;
}

function sameMessages(a: readonly ChatMessage[], b: readonly ChatMessage[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (left.id !== right.id || left.role !== right.role || left.content !== right.content) {
      return false;
    }
    if ((left.contentBlocks?.length ?? 0) !== (right.contentBlocks?.length ?? 0)) return false;
  }
  return true;
}

/**
 * Merges provider-side turns into a loaded conversation.
 *
 * A CodeBuddy in-session scheduled task wakes the native CLI and appends a new user turn plus
 * its answer to the same JSONL file. The UI loaded that file only once, so the new turns never
 * appear. Turns this client sends are written by the same CLI as well, so only the tail after
 * the first unseen user message is taken; the externally owned tail is re-synchronized while it
 * is still the last thing in the transcript (a long run writes its answer in pieces).
 */
export function mergeProviderUpdate(
  existing: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
  state: CodebuddyHistoryMergeState | null,
): { messages: ChatMessage[]; state: CodebuddyHistoryMergeState | null; changed: boolean } {
  const existingUsers = userMessageIndexes(existing);
  const incomingUsers = userMessageIndexes(incoming);
  let nextState = state;

  if (nextState && existingUsers.length > nextState.externalUsers) {
    // This client appended its own turn after the external tail; it is normal history now.
    nextState = null;
  }

  if (incomingUsers.length > existingUsers.length) {
    const startIncoming = incomingUsers[existingUsers.length];
    const startExisting = existing.length;
    return {
      messages: [...existing, ...incoming.slice(startIncoming)],
      state: {
        externalStart: nextState?.externalStart ?? startExisting,
        externalUsers: incomingUsers.length,
      },
      changed: true,
    };
  }

  if (
    nextState
    && incomingUsers.length === existingUsers.length
    && incomingUsers.length === nextState.externalUsers
  ) {
    const baseUsers = existingUsers.filter(index => index < nextState.externalStart).length;
    const startIncoming = incomingUsers[baseUsers];
    if (startIncoming !== undefined) {
      const replacement = incoming.slice(startIncoming);
      if (!sameMessages(existing.slice(nextState.externalStart), replacement)) {
        return {
          messages: [...existing.slice(0, nextState.externalStart), ...replacement],
          state: nextState,
          changed: true,
        };
      }
    }
  }

  return { messages: existing as ChatMessage[], state: nextState, changed: false };
}

function transcriptSignature(files: readonly string[]): string | null {
  const parts: string[] = [];
  for (const file of files) {
    try {
      const stat = fs.statSync(file);
      parts.push(`${file}:${stat.mtimeMs}:${stat.size}`);
    } catch {
      // A file that vanished cannot contribute; leave it out of the signature.
    }
  }
  return parts.length > 0 ? parts.join('|') : null;
}

function readTranscriptMessages(files: readonly string[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const file of files) {
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    messages.push(...parseTranscript(raw));
  }
  return messages;
}

export class CodebuddyConversationHistoryService implements ProviderConversationHistoryService {
  private readonly readSignatures = new Map<string, string>();
  private readonly mergeStates = new Map<string, CodebuddyHistoryMergeState>();

  async hydrateConversationHistory(
    conversation: Conversation,
    _vaultPath: string | null,
    _pathContext?: ProviderHistoryPathContext,
  ): Promise<void> {
    if (conversation.messages.length > 0) {
      return;
    }
    const files = collectTranscriptFiles(conversation);
    if (files.length === 0) {
      return;
    }
    const signature = transcriptSignature(files);
    if (signature) {
      this.readSignatures.set(conversation.id, signature);
    }
    const messages = readTranscriptMessages(files);
    if (messages.length > 0) {
      conversation.messages = messages;
      this.mergeStates.delete(conversation.id);
    }
  }

  /**
   * Picks up turns a provider-side writer appended while this conversation stayed loaded (for
   * example a CodeBuddy in-session scheduled task). The file signature is checked first so a poll
   * on an unchanged transcript only costs a stat call.
   */
  async refreshConversationHistory(
    conversation: Conversation,
    _vaultPath: string | null,
    _pathContext?: ProviderHistoryPathContext,
  ): Promise<boolean> {
    if (conversation.messages.length === 0) {
      // The first load is hydrateConversationHistory's job.
      return false;
    }
    const files = collectTranscriptFiles(conversation);
    if (files.length === 0) {
      return false;
    }
    const signature = transcriptSignature(files);
    if (!signature || signature === this.readSignatures.get(conversation.id)) {
      return false;
    }

    const incoming = readTranscriptMessages(files);
    // Record the signature even when nothing merged, so an unrelated record change (title,
    // usage, snapshot) does not trigger another parse on every poll.
    this.readSignatures.set(conversation.id, signature);

    const merged = mergeProviderUpdate(
      conversation.messages,
      incoming,
      this.mergeStates.get(conversation.id) ?? null,
    );
    if (merged.state) {
      this.mergeStates.set(conversation.id, merged.state);
    } else {
      this.mergeStates.delete(conversation.id);
    }
    if (!merged.changed) {
      return false;
    }
    conversation.messages = merged.messages;
    return true;
  }

  /**
   * The transcript itself belongs to the CLI; Codian only drops its own caches so a deleted
   * conversation id cannot leak a stale refresh signature or merge position.
   */
  async deleteConversationSession(conversation: Conversation): Promise<void> {
    this.readSignatures.delete(conversation.id);
    this.mergeStates.delete(conversation.id);
  }

  resolveSessionIdForConversation(conversation: Conversation | null): string | null {
    return conversation?.sessionId ?? null;
  }

  isPendingForkConversation(): boolean {
    return false;
  }

  buildForkProviderState(): Record<string, unknown> {
    return {};
  }
}
