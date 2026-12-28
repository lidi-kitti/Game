// Корневой компонент: соединение, маршрутизация экранов, тосты.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ClientMessage, ServerMessage } from '../shared/protocol';
import type { PersonalState, ResolutionMessage } from '../shared/types';
import { Battle } from './Battle';
import { CardEditor } from './CardEditor';
import { Customize } from './Customize';
import { Lobby } from './Lobby';
import { Menu } from './Menu';
import { Connection, wsUrl, type ConnStatus } from './net';
import { Rules } from './Rules';
import { loadCustomCards, loadNick, loadSession, saveNick, saveSession } from './storage';

type View = 'menu' | 'editor' | 'customize' | 'rules';

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

function cleanNick(nick: string): string {
  const n = nick.trim().slice(0, 16);
  return n || 'Игрок';
}

export function App() {
  const [personal, setPersonal] = useState<PersonalState | null>(null);
  const [resolution, setResolution] = useState<ResolutionMessage | null>(null);
  const [connStatus, setConnStatus] = useState<ConnStatus>('connecting');
  const [view, setView] = useState<View>('menu');
  const [toast, setToast] = useState<Toast | null>(null);
  const [nick, setNickState] = useState<string>(() => loadNick());
  const [clockOffset, setClockOffset] = useState(0);
  const [initialCode, setInitialCode] = useState<string>(
    () => (new URLSearchParams(location.search).get('room') ?? '').trim().toUpperCase().slice(0, 8),
  );

  const connRef = useRef<Connection | null>(null);
  const sessionRef = useRef(loadSession());
  const nickRef = useRef(nick);
  const autoStartRef = useRef(false);
  const resumingRef = useRef(false);
  const toastTimer = useRef<number | null>(null);

  nickRef.current = nick;

  const showToast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    setToast({ id: Date.now() + Math.random(), text, kind });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), kind === 'error' ? 4500 : 3200);
  }, []);

  useEffect(() => {
    const conn = new Connection(wsUrl());
    connRef.current = conn;

    const offMsg = conn.onMessage((msg: ServerMessage) => {
      switch (msg.t) {
        case 'welcome': {
          resumingRef.current = false;
          sessionRef.current = { code: msg.code, token: msg.token };
          saveSession(sessionRef.current);
          setPersonal(null);
          setResolution(null);
          setView('menu');
          if (autoStartRef.current) {
            autoStartRef.current = false;
            // «Играть с ботами»: создаём комнату, занимаем свободные слоты ботами и стартуем
            conn.send({ t: 'setBot', slot: 1, isBot: true });
            conn.send({ t: 'setBot', slot: 2, isBot: true });
            conn.send({ t: 'setBot', slot: 3, isBot: true });
            conn.send({ t: 'ready', value: true });
            conn.send({ t: 'start' });
          }
          break;
        }
        case 'state': {
          setClockOffset(msg.state.serverNow - Date.now());
          setPersonal(msg.state);
          if (msg.state.phase !== 'resolving') setResolution(null);
          break;
        }
        case 'resolution': {
          setResolution({ steps: msg.steps, remainingMs: msg.remainingMs, totalMs: msg.totalMs });
          break;
        }
        case 'toast':
          showToast(msg.message, 'info');
          break;
        case 'error':
          showToast(msg.message, 'error');
          if (resumingRef.current) {
            resumingRef.current = false;
            sessionRef.current = null;
            saveSession(null);
          }
          break;
        case 'left':
          sessionRef.current = null;
          saveSession(null);
          autoStartRef.current = false;
          setPersonal(null);
          setResolution(null);
          setView('menu');
          break;
        default:
          break;
      }
    });

    const offStatus = conn.onStatus((s) => {
      setConnStatus(s);
      if (s === 'online' && sessionRef.current) {
        resumingRef.current = true;
        conn.send({ t: 'join', code: sessionRef.current.code, name: nickRef.current, token: sessionRef.current.token });
      }
    });

    conn.connect();
    return () => {
      offMsg();
      offStatus();
      conn.destroy();
      connRef.current = null;
    };
  }, [showToast]);

  const send = useCallback(
    (msg: ClientMessage): boolean => {
      const ok = connRef.current?.send(msg) ?? false;
      if (!ok) showToast('Нет соединения с сервером — подождите секунду и повторите', 'error');
      return ok;
    },
    [showToast],
  );

  const updateNick = useCallback((value: string) => {
    const clean = value.slice(0, 16);
    setNickState(clean);
    saveNick(clean);
  }, []);

  const createRoom = useCallback(() => {
    autoStartRef.current = false;
    send({ t: 'create', name: cleanNick(nickRef.current), customCards: loadCustomCards() });
  }, [send]);

  const soloGame = useCallback(() => {
    autoStartRef.current = true;
    send({ t: 'create', name: cleanNick(nickRef.current), customCards: loadCustomCards() });
  }, [send]);

  const joinRoom = useCallback(
    (code: string) => {
      const c = code.trim().toUpperCase();
      if (c.length < 3) {
        showToast('Введите код комнаты', 'error');
        return;
      }
      autoStartRef.current = false;
      send({ t: 'join', code: c, name: cleanNick(nickRef.current) });
    },
    [send, showToast],
  );

  const leave = useCallback(() => {
    autoStartRef.current = false;
    send({ t: 'leave' });
  }, [send]);

  let content: ReactNode;
  if (personal) {
    if (personal.phase === 'lobby') {
      content = <Lobby state={personal} send={send} onLeave={leave} />;
    } else {
      content = <Battle personal={personal} resolution={resolution} clockOffset={clockOffset} send={send} onLeave={leave} />;
    }
  } else if (view === 'editor') {
    content = <CardEditor onBack={() => setView('menu')} onNotice={(m) => showToast(m, 'info')} />;
  } else if (view === 'customize') {
    content = <Customize onBack={() => setView('menu')} />;
  } else if (view === 'rules') {
    content = <Rules onBack={() => setView('menu')} />;
  } else {
    content = (
      <Menu
        nick={nick}
        onNick={updateNick}
        status={connStatus}
        initialCode={initialCode}
        onCodeChange={setInitialCode}
        onCreate={createRoom}
        onSolo={soloGame}
        onJoin={joinRoom}
        onEditor={() => setView('editor')}
        onCustomize={() => setView('customize')}
        onRules={() => setView('rules')}
      />
    );
  }

  return (
    <div className="app">
      {content}
      {connStatus !== 'online' && (
        <div className="conn-banner" role="status">
          {connStatus === 'connecting' ? 'Подключение к серверу…' : 'Соединение потеряно — переподключаемся…'}
        </div>
      )}
      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`} role="alert">
          {toast.text}
        </div>
      )}
    </div>
  );
}
