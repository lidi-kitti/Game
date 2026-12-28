// Лобби комнаты: код, приглашение, слоты, боты, готовность и старт.
import { useState } from 'react';
import type { ClientMessage } from '../shared/protocol';
import type { LobbySlotView, PersonalState } from '../shared/types';

interface Props {
  state: PersonalState;
  send: (msg: ClientMessage) => boolean;
  onLeave: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function Lobby({ state, send, onLeave }: Props) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const slots = state.lobby ?? [];
  const me = slots.find((s) => s.index === state.you);
  const isHost = state.hostIndex === state.you;
  const allOccupied = slots.length === 4 && slots.every((s) => s.occupied);
  const allReady = allOccupied && slots.every((s) => !s.occupied || s.isBot || s.ready);

  const origin = typeof location !== 'undefined' ? location.origin : '';
  const inviteLink = `${origin}/?room=${state.code}`;

  const copy = async (kind: 'code' | 'link') => {
    const ok = await copyText(kind === 'code' ? state.code : inviteLink);
    if (ok) {
      setCopied(kind);
      window.setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1800);
    }
  };

  const toggleBot = (slot: LobbySlotView) => {
    send({ t: 'setBot', slot: slot.index, isBot: !slot.isBot });
  };

  return (
    <div className="screen lobby">
      <header className="page-head">
        <button type="button" className="btn ghost" onClick={onLeave}>
          ← Выйти
        </button>
        <h2>Лобби</h2>
        <div className="room-badge">
          Комната <b>{state.code}</b>
        </div>
      </header>

      <div className="lobby-grid">
        <section className="panel">
          <h3 className="panel-title">
            Слоты <small>4 игрока · 2 команды</small>
          </h3>
          <div className="teams-grid">
            {[0, 1].map((team) => (
              <div key={team} className={`team-col team-${team}`}>
                <h4>{team === 0 ? 'Команда 1 · синие' : 'Команда 2 · оранжевые'}</h4>
                {slots
                  .filter((s) => s.team === team)
                  .map((slot) => (
                    <div key={slot.index} className={`slot ${slot.isBot ? 'bot' : slot.occupied ? 'human' : 'empty'} ${slot.isYou ? 'you' : ''}`}>
                      <span className="slot-avatar" aria-hidden="true">
                        {slot.isBot ? '🤖' : slot.occupied ? (slot.connected ? '🧍' : '📴') : '▫️'}
                      </span>
                      <div className="slot-info">
                        <div className="slot-name">
                          {slot.name}
                          {slot.isYou && <span className="tag you">вы</span>}
                          {slot.isHost && <span className="tag host">хост</span>}
                        </div>
                        <div className="slot-status">
                          {!slot.occupied
                            ? 'свободно'
                            : slot.isBot
                              ? 'бот · готов'
                              : !slot.connected
                                ? 'нет связи…'
                                : slot.ready
                                  ? 'готов'
                                  : 'не готов'}
                        </div>
                      </div>
                      {isHost && !slot.isYou && !slot.occupied && (
                        <button type="button" className="btn small" onClick={() => toggleBot(slot)}>
                          🤖 Бот
                        </button>
                      )}
                      {isHost && slot.isBot && (
                        <button type="button" className="btn small ghost" onClick={() => toggleBot(slot)}>
                          Убрать
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </section>

        <aside className="panel lobby-side">
          <div className="invite-block">
            <div className="invite-label">Код комнаты</div>
            <div className="invite-code">{state.code}</div>
            <div className="invite-actions">
              <button type="button" className="btn small" onClick={() => copy('code')}>
                {copied === 'code' ? '✓ Скопировано' : 'Копировать код'}
              </button>
              <button type="button" className="btn small ghost" onClick={() => copy('link')}>
                {copied === 'link' ? '✓ Ссылка скопирована' : 'Копировать ссылку'}
              </button>
            </div>
            <div className="invite-url">{inviteLink}</div>
          </div>

          {state.extraCards.length > 0 && (
            <div className="lobby-note">🛠 Ваши карты в пуле матча: {state.extraCards.map((c) => c.name).join(', ')}</div>
          )}

          <div className="lobby-actions">
            {me && (
              <button
                type="button"
                className={`btn big ${me.ready ? 'ready-on' : 'accent'}`}
                onClick={() => send({ t: 'ready', value: !me.ready })}
              >
                {me.ready ? '✓ Вы готовы — отменить' : 'Я готов'}
              </button>
            )}
            {isHost ? (
              <button
                type="button"
                className="btn big primary"
                disabled={!allReady}
                onClick={() => send({ t: 'start' })}
              >
                ⚔️ Начать бой
              </button>
            ) : (
              <div className="lobby-hint">Ждём, когда хост начнёт бой.</div>
            )}
            {isHost && !allOccupied && <div className="lobby-hint">Заполните свободные слоты игроками или ботами.</div>}
            {isHost && allOccupied && !allReady && <div className="lobby-hint">Все игроки должны нажать «Я готов».</div>}
          </div>
        </aside>
      </div>
    </div>
  );
}
