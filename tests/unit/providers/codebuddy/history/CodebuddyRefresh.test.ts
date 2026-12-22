import type { ChatMessage } from '@/core/types';
import { mergeProviderUpdate } from '@/providers/codebuddy/history/CodebuddyConversationHistoryService';

function message(id: string, role: 'user' | 'assistant', content: string): ChatMessage {
  return { id, role, content, timestamp: 1 };
}

const base = [
  message('u1', 'user', 'first question'),
  message('a1', 'assistant', 'first answer'),
];

describe('Codebuddy provider refresh merge', () => {
  it('appends turns the scheduled task added and remembers where they start', () => {
    const incoming = [
      ...base,
      message('u2', 'user', 'cron check'),
      message('a2', 'assistant', 'checked'),
    ];

    const merged = mergeProviderUpdate(base, incoming, null);

    expect(merged.changed).toBe(true);
    expect(merged.messages).toEqual(incoming);
    expect(merged.state).toEqual({ externalStart: 2, externalUsers: 2 });
  });

  it('is idempotent when the transcript did not change', () => {
    const incoming = [
      ...base,
      message('u2', 'user', 'cron check'),
      message('a2', 'assistant', 'checked'),
    ];
    const first = mergeProviderUpdate(base, incoming, null);
    const second = mergeProviderUpdate(first.messages, incoming, first.state);

    expect(second.changed).toBe(false);
    expect(second.messages).toEqual(incoming);
  });

  it('replaces the external tail while a long run is still writing its answer', () => {
    const first = mergeProviderUpdate(
      base,
      [...base, message('u2', 'user', 'cron'), message('a2', 'assistant', 'partial')],
      null,
    );
    const completed = [
      ...base,
      message('u2', 'user', 'cron'),
      message('a2', 'assistant', 'partial and the rest'),
    ];

    const second = mergeProviderUpdate(first.messages, completed, first.state);

    expect(second.changed).toBe(true);
    expect(second.messages).toEqual(completed);
  });

  it('stops rewriting the external tail once this client sends its own turn', () => {
    const incoming = [...base, message('u2', 'user', 'cron'), message('a2', 'assistant', 'done')];
    const first = mergeProviderUpdate(base, incoming, null);
    const withClientTurn = [...first.messages, message('u3', 'user', 'my follow-up')];
    const afterClient = mergeProviderUpdate(
      withClientTurn,
      [...incoming, message('u3', 'user', 'my follow-up')],
      first.state,
    );

    expect(afterClient.changed).toBe(false);
    expect(afterClient.state).toBeNull();
  });

  it('picks up another scheduled turn after a client-owned turn', () => {
    const withClientTurn = [
      ...base,
      message('u2', 'user', 'cron'),
      message('a2', 'assistant', 'done'),
      message('u3', 'user', 'my follow-up'),
      message('a3', 'assistant', 'answered'),
    ];
    const incoming = [
      ...withClientTurn,
      message('u4', 'user', 'cron again'),
      message('a4', 'assistant', 'checked again'),
    ];

    const merged = mergeProviderUpdate(
      withClientTurn,
      incoming,
      { externalStart: 2, externalUsers: 2 },
    );

    expect(merged.changed).toBe(true);
    expect(merged.messages.slice(withClientTurn.length)).toEqual(incoming.slice(withClientTurn.length));
    expect(merged.state).toEqual({ externalStart: 6, externalUsers: 4 });
  });
});
