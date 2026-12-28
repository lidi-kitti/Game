// Главное меню: ник, создание комнаты, вход по коду, соло с ботами, редактор/кастомизация/правила.
import { useState, type FormEvent } from 'react';
import type { ConnStatus } from './net';
import { loadCustomCards } from './storage';

interface Props {
  nick: string;
  onNick: (v: string) => void;
  status: ConnStatus;
  initialCode: string;
  onCodeChange: (v: string) => void;
  onCreate: () => void;
  onSolo: () => void;
  onJoin: (code: string) => void;
  onEditor: () => void;
  onCustomize: () => void;
  onRules: () => void;
}

export function Menu({ nick, onNick, status, initialCode, onCodeChange, onCreate, onSolo, onJoin, onEditor, onCustomize, onRules }: Props) {
  const [code, setCode] = useState(initialCode);
  const offline = status !== 'online';
  const customCount = loadCustomCards().length;

  const updateCode = (v: string) => {
    const clean = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setCode(clean);
    onCodeChange(clean);
  };

  const submitJoin = (e: FormEvent) => {
    e.preventDefault();
    onJoin(code);
  };

  return (
    <div className="screen menu">
      <div className="menu-hero">
        <div className="hero-stones" aria-hidden="true">
          <span className="hero-stone s1">•_•</span>
          <span className="hero-chain">⛓</span>
          <span className="hero-stone s2">&gt;_&lt;</span>
        </div>
        <h1 className="logo">ЛОБ В ЛОБ</h1>
        <p className="tagline">
          Карточная дуэль 2×2: у каждого — <b>камень</b> (атака) и <b>цепь</b> (защита).
          <br />
          Ломай цепи врагов. Сохрани свои.
        </p>
      </div>

      <div className="menu-card panel">
        <label className="field">
          <span className="field-label">Ваш ник</span>
          <input
            className="input"
            value={nick}
            onChange={(e) => onNick(e.target.value)}
            placeholder="Игрок"
            maxLength={16}
            autoComplete="nickname"
          />
        </label>

        <button type="button" className="btn primary big" onClick={onSolo} disabled={offline}>
          🤖 Играть с ботами
        </button>
        <div className="menu-hint">Соло-матч 1 против трёх ботов — идеально, чтобы освоиться.</div>

        <button type="button" className="btn accent big" onClick={onCreate} disabled={offline}>
          ＋ Создать комнату
        </button>
        <div className="menu-hint">
          Создайте комнату и отправьте друзьям код или ссылку. Свободные слоты можно занять ботами, а в идущем матче —
          подключиться вместо бота.
        </div>

        <div className="menu-divider">
          <span>или войдите в комнату друга</span>
        </div>
        <form className="join-form" onSubmit={submitJoin}>
          <input
            className="input code-input"
            value={code}
            onChange={(e) => updateCode(e.target.value)}
            placeholder="Код комнаты"
            aria-label="Код комнаты"
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <button type="submit" className="btn big join-btn" disabled={offline || code.length < 3}>
            Войти
          </button>
        </form>

        <div className="menu-links">
          <button type="button" className="btn ghost" onClick={onRules}>
            📖 Правила
          </button>
          <button type="button" className="btn ghost" onClick={onEditor}>
            🛠 Редактор карт{customCount > 0 ? ` (${customCount})` : ''}
          </button>
          <button type="button" className="btn ghost" onClick={onCustomize}>
            🎨 Кастомизация камня
          </button>
        </div>
      </div>

      <footer className="menu-foot">Энергия 3 за раунд · Реакции стихий: Пар, Лава, Ледяная броня · До 16 раундов</footer>
    </div>
  );
}
