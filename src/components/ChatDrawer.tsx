import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2, X } from 'lucide-react';
import type { ChatMessage, EmoteType, PlayerState } from '../shared/types';
import { ALLOWED_EMOJIS } from '../shared/validation';

interface ChatDrawerProps {
  messages: ChatMessage[];
  players: PlayerState[];
  youId: string;
  peerVolumes: Record<string, number>;
  onClose: () => void;
  onSendChat: (text: string) => void;
  onEmote: (action: EmoteType) => void;
  onReaction: (emoji: string) => void;
  onPeerVolume: (peerId: string, volume: number) => void;
}

export function ChatDrawer({
  messages,
  players,
  youId,
  peerVolumes,
  onClose,
  onSendChat,
  onEmote,
  onReaction,
  onPeerVolume,
}: ChatDrawerProps) {
  const [tab, setTab] = useState<'chat' | 'players'>('chat');
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, tab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setDraft('');
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 w-full max-w-[340px] flex flex-col bg-[#191411] border-l border-[#f6f0e8]/12 text-[#f6f0e8] animate-panel-in"
      role="dialog"
      aria-label="Chat and Players"
    >
      <div className="px-4 py-3 border-b border-[#f6f0e8]/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#120f0d]">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              tab === 'chat' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setTab('players')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              tab === 'players' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
            }`}
          >
            Players ({players.length}/5)
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat panel"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {tab === 'chat' ? (
        <>
          <div className="flex-1 overflow-y-auto van-scroll p-4 flex flex-col gap-3">
            {messages.length === 0 && (
              <p className="text-xs text-[#9c8c7c] text-center py-6">No messages yet. Say hi to the van.</p>
            )}
            {messages.map((m) => (
              <div key={m.id} className="flex flex-col gap-0.5">
                {m.kind === 'system' ? (
                  <p className="text-[11px] text-[#9c8c7c] italic leading-snug">{m.text}</p>
                ) : (
                  <>
                    <div className="flex items-baseline gap-2">
                      <span className={`text-xs font-semibold ${m.senderId === youId ? 'text-[#e8a468]' : 'text-[#f6f0e8]'}`}>
                        {m.senderName}
                      </span>
                      <span className="text-[10px] text-[#8e7f6f] font-mono tabular-nums">
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-sm text-[#e7ddd0] break-words leading-relaxed">{m.text}</p>
                  </>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {/* Quick emotes & emoji reactions */}
          <div className="px-4 py-2 border-t border-[#f6f0e8]/8 flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              {(['wave', 'laugh', 'dance'] as const).map((action) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => onEmote(action)}
                  className="flex-1 min-h-[32px] rounded-md bg-[#231c18] hover:bg-[#312721] text-[11px] font-medium capitalize text-[#e7ddd0] cursor-pointer"
                >
                  {action}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-1">
              {ALLOWED_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReaction(emoji)}
                  aria-label={`React ${emoji}`}
                  className="w-8 h-8 rounded-md hover:bg-[#2b221d] text-base flex items-center justify-center cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-3 border-t border-[#f6f0e8]/10 flex items-center gap-2">
            <input
              type="text"
              value={draft}
              maxLength={280}
              placeholder="Write a message..."
              onChange={(e) => setDraft(e.target.value)}
              className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] focus:border-[#e8a468] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="w-10 h-10 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto van-scroll p-4 flex flex-col gap-3">
          {players.map((p) => {
            const vol = peerVolumes[p.id] ?? 1;
            return (
              <div key={p.id} className="p-3 rounded-lg bg-[#231c18] border border-[#f6f0e8]/8 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#f6f0e8] truncate">
                      {p.nickname}
                      {p.id === youId ? ' (You)' : ''}
                    </div>
                    <div className="text-[11px] text-[#9c8c7c]">
                      {p.isHost ? 'Host' : 'Guest'} · {p.action === 'sit' ? 'Seated' : p.action}
                    </div>
                  </div>
                  <div className="text-[#b2a392] shrink-0" title={p.isMuted ? 'Muted' : 'Mic active'}>
                    {p.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#7c9678]" />}
                  </div>
                </div>
                {p.id !== youId && (
                  <div className="flex items-center gap-2 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-[#9c8c7c]" />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vol}
                      aria-label={`Voice volume for ${p.nickname}`}
                      onChange={(e) => onPeerVolume(p.id, Number(e.target.value))}
                      className="van-slider"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-[#9c8c7c] w-8 text-right">
                      {Math.round(vol * 100)}%
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
