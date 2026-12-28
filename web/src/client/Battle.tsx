// Экран боя: шапка с таймером, арена, журнал, панель действий, воспроизведение разыгровки и итоги.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cellCenter } from '../shared/board';
import { BUILTIN_CARDS_BY_ID, cardDescription } from '../shared/cards';
import { previewCard } from '../shared/effects';
import type { ClientMessage } from '../shared/protocol';
import { stepDuration } from '../shared/timing';
import {
  CELL,
  GRID_COLS,
  GRID_ROWS,
  TIER_INFO,
  type CardDef,
  type Cell,
  type PersonalState,
  type Phase,
  type PositionTier,
  type PublicState,
  type ResolutionMessage,
  type Step,
} from '../shared/types';
import { Arena } from './Arena';
import { CardView } from './CardView';
import { playStepSound, playUi } from './sfx';
import { loadLook, loadSoundOn, saveSoundOn } from './storage';

interface Props {
  personal: PersonalState;
  resolution: ResolutionMessage | null;
  clockOffset: number;
  send: (msg: ClientMessage) => boolean;
  onLeave: () => void;
}

interface PlayState {
  snapshot: PublicState;
  step: Step;
  index: number;
}

const PHASE_LABEL: Record<Phase, string> = {
  lobby: 'Лобби',
  select: 'Выбор карт',
  trap_place: 'Установка ловушек',
  position: 'Позиции',
  resolving: 'Разыгровка',
  match_over: 'Матч завершён',
};

const TEAM_NAMES = ['Команда 1', 'Команда 2'];

function PhaseTimer({ deadline, duration, clockOffset }: { deadline: number | null; duration: number; clockOffset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  if (!deadline || duration <= 0) return null;
  const remaining = Math.max(0, deadline - (now + clockOffset));
  const ratio = Math.max(0, Math.min(1, remaining / duration));
  const sec = Math.ceil(remaining / 1000);
  return (
    <div className={`phase-timer ${sec <= 5 && remaining > 0 ? 'urgent' : ''}`} title="Осталось времени">
      <div className="timer-bar">
        <i style={{ width: `${ratio * 100}%` }} />
      </div>
      <span className="timer-num">{remaining <= 0 ? 0 : sec} с</span>
    </div>
  );
}

export function Battle({ personal, resolution, clockOffset, send, onLeave }: Props) {
  const [play, setPlay] = useState<PlayState | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(loadSoundOn());
  const look = useMemo(() => loadLook(), []);

  const logRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const soundRef = useRef(soundOn);
  const lastRoundRef = useRef(0);
  soundRef.current = soundOn;

  const you = personal.you;
  const youTeam = you < 2 ? 0 : 1;
  const cards = useMemo(() => {
    const map: Record<string, CardDef> = { ...BUILTIN_CARDS_BY_ID };
    for (const c of personal.extraCards) map[c.id] = c;
    return map;
  }, [personal.extraCards]);

  // Новое состояние с сервера всегда завершает воспроизведение разыгровки.
  useEffect(() => {
    setPlay(null);
  }, [personal]);

  // Сброс локального выбора при смене раунда / раздачи / после отправки
  const handKey = personal.hand.join('|');
  const pickKey = personal.myPick.join('|');
  const submittedMe = !!personal.submitted[you];
  useEffect(() => {
    setSelected(personal.myPick.slice());
    setHint(null);
    setHoverId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personal.round, handKey, pickKey, submittedMe]);

  // Воспроизведение шагов разыгровки синхронно у всех клиентов
  useEffect(() => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
    if (!resolution || resolution.steps.length === 0) return;
    const { steps, remainingMs } = resolution;
    const sumDur = steps.reduce((s, r) => s + stepDuration(r.step), 0);
    const startOffset = Math.max(0, sumDur - Math.max(0, remainingMs));
    let offset = 0;
    steps.forEach((rec, i) => {
      const at = Math.max(0, offset - startOffset);
      offset += stepDuration(rec.step);
      const show = () => {
        setPlay({ snapshot: rec.snapshot, step: rec.step, index: i });
        if (soundRef.current && (startOffset === 0 || at > 0)) playStepSound(rec.step);
        const lines = [rec.step.text];
        const s = rec.step;
        if (s.kind === 'card' || s.kind === 'reaction' || s.kind === 'trap_triggered') {
          for (const d of s.details) lines.push(`    ${d}`);
        }
        setLog((prev) => [...prev, ...lines].slice(-140));
      };
      if (at <= 0) show();
      else timersRef.current.push(window.setTimeout(show, at));
    });
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
      timersRef.current = [];
    };
  }, [resolution]);

  // Заголовок раунда в журнале
  useEffect(() => {
    if (!play && personal.phase === 'select' && personal.round !== lastRoundRef.current) {
      lastRoundRef.current = personal.round;
      setLog((prev) => [...prev, `── Раунд ${personal.round} ──`].slice(-140));
    }
  }, [personal.phase, personal.round, play]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log, play?.index]);

  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(null), 3000);
    return () => window.clearTimeout(t);
  }, [hint]);

  const view: PublicState = play ? play.snapshot : personal;
  const step = play?.step ?? null;
  const phase = view.phase;
  const me = view.players[you];
  const alive = !!me?.alive && me.chain.intact;
  const energy = view.energyPerRound || personal.energyPerRound || 3;
  const usedEnergy = selected.reduce((s, id) => s + (cards[id]?.cost ?? 0), 0);
  const canChoose = phase === 'select' && alive && !view.submitted[you] && personal.hand.length > 0;
  const aliveList = view.players.filter((p) => p.alive && p.chain.intact);
  const submittedCount = aliveList.filter((p) => view.submitted[p.index]).length;
  const chosenCount = aliveList.filter((p) => view.positionChosen[p.index]).length;
  const teamScore = (team: number) =>
    view.players.filter((p) => p.team === team && p.alive && p.chain.intact).reduce((s, p) => s + p.chain.durability, 0);
  const isHost = personal.hostIndex === you;

  const hoverCard = hoverId ? cards[hoverId] : null;
  const badges = useMemo(
    () => (hoverCard && phase === 'select' && alive && !view.submitted[you] ? previewCard(view.players, view.traps, you, hoverCard) : []),
    [hoverCard, phase, alive, view.players, view.traps, view.submitted, you],
  );

  const myTrapTurn = phase === 'trap_place' && view.activeTrap?.playerIndex === you;
  const placement = useMemo(() => {
    if (!myTrapTurn) return null;
    const valid = new Set<string>();
    for (let y = 0; y < GRID_ROWS; y++) {
      for (let x = 0; x < GRID_COLS; x++) {
        if (view.traps.some((t) => t.cell.x === x && t.cell.y === y)) continue;
        const center = cellCenter({ x, y });
        if (view.players.some((p) => p.alive && Math.hypot(p.stone.pos.x - center.x, p.stone.pos.y - center.y) < CELL * 0.55)) continue;
        valid.add(`${x},${y}`);
      }
    }
    return {
      valid,
      onPlace: (cell: Cell) => {
        playUi('click');
        send({ t: 'placeTrap', cell });
      },
    };
  }, [myTrapTurn, view.traps, view.players, send]);

  const toggleCard = (id: string) => {
    if (!canChoose) return;
    const cost = cards[id]?.cost ?? 0;
    if (selected.includes(id)) {
      setSelected(selected.filter((x) => x !== id));
      playUi('deselect');
      setHint(null);
      return;
    }
    if (usedEnergy + cost > energy) {
      playUi('error');
      setHint(`Не хватает энергии: «${cards[id]?.name ?? id}» стоит ${cost}, свободно ${energy - usedEnergy}`);
      return;
    }
    setSelected([...selected, id]);
    playUi('select');
    setHint(null);
  };

  const confirmPick = () => {
    if (!canChoose) return;
    playUi('confirm');
    send({ t: 'select', cardIds: selected });
  };

  const passPick = () => {
    if (!canChoose) return;
    playUi('click');
    send({ t: 'select', cardIds: [] });
  };

  const pickPosition = (tier: PositionTier) => {
    playUi('click');
    send({ t: 'position', tier });
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    saveSoundOn(next);
    if (next) playUi('click');
  };

  // Подпись над ареной: текущий шаг разыгровки или подсказка фазы
  let caption: ReactNode;
  if (phase === 'resolving' && step) {
    const withDetails = step.kind === 'card' || step.kind === 'reaction' || step.kind === 'trap_triggered';
    caption = (
      <div key={play?.index ?? 0} className={`step-caption k-${step.kind}`}>
        <div className="step-caption-title">{step.text}</div>
        {withDetails && step.details.length > 0 && (
          <div className="step-caption-details">
            {step.details.map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
        )}
      </div>
    );
  } else if (phase === 'select') {
    caption = canChoose ? (
      <div className="step-caption hint">
        <div className="step-caption-title">
          ⚡ Энергия {usedEnergy}/{energy} · выберите карты и нажмите «Сыграть»
        </div>
        <div className="step-caption-details">
          <span>Наведите на карту — на арене появятся её эффекты. Реакции стихий с союзником усиливают команду.</span>
        </div>
      </div>
    ) : (
      <div className="step-caption hint">
        <div className="step-caption-title">
          {alive ? `Выбор сделан. Ждём остальных… (${submittedCount}/${aliveList.length})` : 'Вы вне игры — наблюдаете за командой'}
        </div>
      </div>
    );
  } else if (phase === 'trap_place') {
    const at = view.activeTrap;
    caption = (
      <div className="step-caption hint">
        <div className="step-caption-title">
          {at && at.playerIndex === you
            ? `🪤 Поставьте ловушку «${cards[at.cardId]?.name ?? 'Ловушка'}» — кликните по зелёной клетке`
            : at
              ? `🪤 ${view.players[at.playerIndex]?.name ?? 'Игрок'} ставит ловушку…`
              : 'Установка ловушек'}
        </div>
        {at && at.playerIndex === you && cards[at.cardId] && (
          <div className="step-caption-details">
            <span>{cardDescription(cards[at.cardId])}</span>
          </div>
        )}
      </div>
    );
  } else if (phase === 'position') {
    caption = (
      <div className="step-caption hint">
        <div className="step-caption-title">
          {alive
            ? view.positionChosen[you]
              ? `Позиция выбрана. Ждём остальных… (${chosenCount}/${aliveList.length})`
              : '🧭 Выберите позицию камня на этот раунд'
            : 'Вы вне игры — наблюдаете за командой'}
        </div>
      </div>
    );
  } else if (phase === 'match_over') {
    caption = null;
  } else {
    caption = (
      <div className="step-caption hint">
        <div className="step-caption-title">⏳ Разыгровка…</div>
      </div>
    );
  }

  const winner = view.winnerTeam;
  const showResult = phase === 'match_over' && !resolution && !play;

  return (
    <div className="battle">
      <header className="battle-top">
        <button type="button" className="btn ghost small" onClick={onLeave}>
          ← Выйти
        </button>
        <div className="round-badge" title={`Раунд ${view.round} из ${view.maxRounds}`}>
          Раунд <b>{view.round}</b>
          <span className="muted">/{view.maxRounds}</span>
        </div>
        <div className={`phase-badge phase-${phase}`}>{PHASE_LABEL[phase]}</div>
        {!play && personal.phase !== 'resolving' && (
          <PhaseTimer deadline={personal.deadline} duration={personal.phaseDurationMs} clockOffset={clockOffset} />
        )}
        <div className="top-spacer" />
        <div className="team-score" title="Суммарная прочность цепей команд">
          <span className="ts t0">🔵 {teamScore(0)}</span>
          <span className="ts-sep">:</span>
          <span className="ts t1">🟠 {teamScore(1)}</span>
        </div>
        <div className="room-tag" title="Код комнаты">
          {personal.code}
        </div>
        <button type="button" className="btn ghost small sound-btn" onClick={toggleSound} title={soundOn ? 'Выключить звук' : 'Включить звук'}>
          {soundOn ? '🔊' : '🔇'}
        </button>
      </header>

      <div className="battle-main">
        <div className="arena-column">
          <div className="caption-area">{caption}</div>
          <Arena view={view} you={you} look={look} step={step} badges={badges} placement={placement} cards={cards} />
        </div>
        <aside className="log-panel panel">
          <div className="log-title">Журнал боя</div>
          <div className="log-lines" ref={logRef}>
            {log.length === 0 ? <div className="log-empty">Здесь появится ход боя.</div> : log.map((line, i) => (
              <div key={i} className={`log-line ${line.startsWith('    ') ? 'detail' : ''} ${line.startsWith('──') ? 'round' : ''}`}>
                {line.trim()}
              </div>
            ))}
          </div>
        </aside>
      </div>

      <section className="controls panel">
        {phase === 'select' && canChoose && (
          <div className="hand-zone">
            <div className="hand-head">
              <div className="energy-box">
                <span className="energy-label">Энергия</span>
                <div className="energy-pips" aria-label={`Потрачено ${usedEnergy} из ${energy}`}>
                  {Array.from({ length: energy }).map((_, i) => (
                    <i key={i} className={i < usedEnergy ? 'used' : 'free'} />
                  ))}
                </div>
                <b className="energy-num">
                  {usedEnergy}/{energy}
                </b>
              </div>
              <div className="hand-title">Ваша рука — выберите одну или несколько карт</div>
              {hint && <div className="hand-hint">⚠ {hint}</div>}
            </div>
            <div className="hand-cards">
              {personal.hand.map((id) => {
                const card = cards[id];
                if (!card) return null;
                const isSel = selected.includes(id);
                return (
                  <CardView
                    key={id}
                    card={card}
                    selected={isSel}
                    affordable={isSel || usedEnergy + card.cost <= energy}
                    onClick={() => toggleCard(id)}
                    onHover={setHoverId}
                  />
                );
              })}
            </div>
            <div className="hand-actions">
              <button type="button" className="btn primary big" disabled={selected.length === 0} onClick={confirmPick}>
                ⚔️ Сыграть{selected.length > 0 ? ` (${selected.length})` : ''}
              </button>
              <button type="button" className="btn ghost" onClick={passPick}>
                Пропустить ход
              </button>
            </div>
          </div>
        )}

        {phase === 'select' && !canChoose && (
          <div className="wait-zone">
            {alive && personal.myPick.length > 0 && (
              <div className="picked-list">
                <span className="picked-label">Ваш выбор:</span>
                {personal.myPick.map((id) => (
                  <span key={id} className="picked-card">
                    ⚡{cards[id]?.cost ?? '?'} {cards[id]?.name ?? id}
                  </span>
                ))}
              </div>
            )}
            {alive && (
              <div className="submitted-row">
                {aliveList.map((p) => (
                  <span key={p.index} className={`sub-chip ${view.submitted[p.index] ? 'done' : ''}`}>
                    {view.submitted[p.index] ? '✓' : '…'} {p.name}
                    {p.index === you && ' (вы)'}
                  </span>
                ))}
              </div>
            )}
            {!alive && <div className="wait-text">Ваша цепь разрушена — вы наблюдаете за боем. Ваша команда ещё может победить!</div>}
            <div className="wait-text">Ожидание выбора остальных игроков…</div>
          </div>
        )}

        {phase === 'trap_place' && (
          <div className="wait-zone">
            {myTrapTurn ? (
              <>
                <div className="wait-text">
                  Кликните по зелёной клетке на арене, чтобы установить ловушку
                  {view.activeTrap && view.activeTrap.remaining > 1 ? ` (осталось ловушек: ${view.activeTrap.remaining})` : ''}.
                </div>
                <div className="trap-legend">Ловушка срабатывает, когда вражеский камень атакует из этой или соседней клетки.</div>
                <button type="button" className="btn ghost" onClick={() => send({ t: 'skipTrap' })}>
                  Пропустить ловушку
                </button>
              </>
            ) : (
              <div className="wait-text">
                {view.activeTrap && view.activeTrap.playerIndex !== you
                  ? `${view.players[view.activeTrap.playerIndex]?.name ?? 'Игрок'} устанавливает ловушку…`
                  : 'Ожидание…'}
              </div>
            )}
          </div>
        )}

        {phase === 'position' && (
          <div className="wait-zone">
            {alive && !view.positionChosen[you] ? (
              <>
                <div className="tier-title">🧭 Выберите позицию камня на раунд</div>
                <div className="tier-grid">
                  {(Object.keys(TIER_INFO) as PositionTier[]).map((tier) => (
                    <button key={tier} type="button" className={`tier-btn tier-${tier}`} onClick={() => pickPosition(tier)}>
                      <span className="tier-icon">{TIER_INFO[tier].icon}</span>
                      <span className="tier-name">{TIER_INFO[tier].name}</span>
                      <span className="tier-desc">{TIER_INFO[tier].desc}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {alive && (
                  <div className="tier-title">
                    Ваша позиция: {TIER_INFO[me.positionTier].icon} {TIER_INFO[me.positionTier].name}
                  </div>
                )}
                <div className="submitted-row">
                  {aliveList.map((p) => (
                    <span key={p.index} className={`sub-chip ${view.positionChosen[p.index] ? 'done' : ''}`}>
                      {view.positionChosen[p.index] ? '✓' : '…'} {p.name}
                      {p.index === you && ' (вы)'}
                    </span>
                  ))}
                </div>
                <div className="wait-text">{alive ? 'Ожидание остальных игроков…' : 'Вы вне игры — наблюдаете за командой.'}</div>
              </>
            )}
          </div>
        )}

        {(phase === 'resolving' || (phase === 'select' && play)) && (
          <div className="wait-zone">
            <div className="wait-text">⏳ Разыгровка раунда…</div>
          </div>
        )}

        {phase === 'match_over' && !showResult && (
          <div className="wait-zone">
            <div className="wait-text">Подводим итоги…</div>
          </div>
        )}

        {phase === 'match_over' && showResult && (
          <div className="wait-zone">
            <div className="wait-text">Матч завершён.</div>
          </div>
        )}
      </section>

      {showResult && (
        <div className="result-overlay" role="dialog" aria-modal="true">
          <div className={`result-card panel ${winner === null ? 'draw' : winner === youTeam ? 'win' : 'lose'}`}>
            <div className="result-emoji">{winner === null ? '🤝' : winner === youTeam ? '🏆' : '💔'}</div>
            <h2 className="result-title">
              {winner === null ? 'Ничья!' : winner === youTeam ? 'Победа!' : 'Поражение'}
            </h2>
            <div className="result-sub">
              {winner === null
                ? 'Обе команды сравнялись по прочности цепей.'
                : `${TEAM_NAMES[winner]} побеждает: цепи соперника разрушены${view.round >= view.maxRounds ? ' (или по лимиту раундов)' : ''}.`}
            </div>
            <div className="result-teams">
              {[0, 1].map((team) => (
                <div key={team} className={`result-team t${team} ${winner === team ? 'champion' : ''}`}>
                  <div className="rt-name">
                    {team === 0 ? '🔵' : '🟠'} {TEAM_NAMES[team]}
                  </div>
                  {view.players
                    .filter((p) => p.team === team)
                    .map((p) => (
                      <div key={p.index} className={`rt-player ${p.alive ? '' : 'dead'}`}>
                        <span>
                          {p.name}
                          {p.index === you ? ' (вы)' : ''}
                        </span>
                        <span>{p.alive && p.chain.intact ? `⛓ ${p.chain.durability}/${p.chain.maxDurability}` : '💔 выбыл'}</span>
                      </div>
                    ))}
                </div>
              ))}
            </div>
            <div className="result-rounds">Раундов сыграно: {view.round}</div>
            <div className="result-actions">
              {isHost ? (
                <>
                  <button type="button" className="btn primary big" onClick={() => send({ t: 'rematch' })}>
                    🔁 Реванш
                  </button>
                  <button type="button" className="btn big" onClick={() => send({ t: 'toLobby' })}>
                    Вернуться в лобби
                  </button>
                </>
              ) : (
                <div className="result-wait">Ждём решения хоста: реванш или возврат в лобби…</div>
              )}
              <button type="button" className="btn ghost" onClick={onLeave}>
                Выйти в меню
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
