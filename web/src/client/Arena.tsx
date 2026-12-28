// Арена боя: камни, цепи, сетка ловушек, всплывающие эффекты и предпросмотр карт.
import type { CSSProperties } from 'react';
import { chainPos, cellCenter } from '../shared/board';
import { TRAP_ICONS, trapLabel } from '../shared/cards';
import type { PreviewBadge } from '../shared/effects';
import { REACTION_INFO } from '../shared/elements';
import {
  ELEMENT_INFO,
  EMOTION_COLORS,
  EMOTION_FACES,
  GRID_COLS,
  GRID_ROWS,
  TIER_INFO,
  type CardDef,
  type Cell,
  type PublicState,
  type Step,
  type Vec,
} from '../shared/types';
import type { StoneLook } from './storage';

interface Props {
  view: PublicState;
  you: number;
  look: StoneLook;
  step: Step | null;
  badges: PreviewBadge[];
  placement: { valid: Set<string>; onPlace: (cell: Cell) => void } | null;
  cards: Record<string, CardDef>;
}

function pct(pos: Vec): CSSProperties {
  return { left: `${(pos.x / 640) * 100}%`, top: `${(pos.y / 320) * 100}%` };
}

function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function chainColor(ratio: number, defense: number): string {
  if (defense > 0) return ratio > 0.5 ? '#8fb8ff' : '#6f8fe0';
  if (ratio > 0.6) return '#6fd08a';
  if (ratio > 0.3) return '#e6c04a';
  return '#e2604e';
}

export function Arena({ view, you, look, step, badges, placement, cards }: Props) {
  const floaterFor = (i: number): { text: string; tone: string } | null => {
    if (!step) return null;
    switch (step.kind) {
      case 'attack':
        if (step.target === i) {
          if (step.dodged) return { text: 'мимо', tone: 'dodge' };
          // урон дублируется всплывашкой у цепи; над камнем показываем только «поглощено»
          if (step.damage > 0) return null;
          return { text: '0', tone: 'block' };
        }
        return null;
      case 'reaction':
        return step.targets.includes(i) ? { text: REACTION_INFO[step.reaction].icon, tone: 'react' } : null;
      case 'stunned':
        return step.player === i ? { text: '💫', tone: 'dodge' } : null;
      case 'status_tick':
        return step.player === i ? { text: '☠ −1', tone: 'poison' } : null;
      case 'card':
        return step.player === i ? { text: `«${step.cardName}»`, tone: 'card' } : null;
      case 'trap_triggered':
        return step.player === i ? { text: '🪤', tone: 'trap' } : null;
      default:
        return null;
    }
  };

  const trappedCell = step?.kind === 'trap_triggered' ? step.cell : null;

  return (
    <div className={`arena phase-${view.phase}`}>
      <div className="arena-bg" aria-hidden="true" />
      <div className="arena-team-label left">КОМАНДА 1</div>
      <div className="arena-team-label right">КОМАНДА 2</div>

      {/* Сетка установки ловушки */}
      {placement && (
        <div className="trap-grid">
          {Array.from({ length: GRID_ROWS }).map((_, y) =>
            Array.from({ length: GRID_COLS }).map((__, x) => {
              const valid = placement.valid.has(cellKey(x, y));
              const style: CSSProperties = {
                left: `${(x / GRID_COLS) * 100}%`,
                top: `${(y / GRID_ROWS) * 100}%`,
                width: `${100 / GRID_COLS}%`,
                height: `${100 / GRID_ROWS}%`,
              };
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  className={`grid-cell ${valid ? 'valid' : 'invalid'}`}
                  style={style}
                  disabled={!valid}
                  onClick={() => placement.onPlace({ x, y })}
                  aria-label={`Клетка ${x + 1}, ${y + 1}`}
                />
              );
            }),
          )}
        </div>
      )}

      {/* Ловушки (только своей команды) */}
      {view.traps.map((t) => {
        const c = cellCenter(t.cell);
        const label = trapLabel(t.effectType, t.value);
        return (
          <div
            key={t.id}
            className={`trap ${t.ownerIndex === you ? 'mine' : 'ally'}`}
            style={pct(c)}
            title={`${label} — срабатывает, когда вражеский камень атакует из этой или соседней клетки`}
          >
            <span>{TRAP_ICONS[t.effectType] ?? '🪤'}</span>
          </div>
        );
      })}

      {/* Цепи */}
      {view.players.map((p) => {
        const pos = chainPos(p.index);
        const ch = p.chain;
        const dead = !ch.intact || !p.alive;
        const ratio = dead ? 0 : ch.durability / Math.max(1, ch.maxDurability);
        const hit = step?.kind === 'attack' && step.target === p.index && !step.dodged && step.damage > 0;
        const destroyed = step?.kind === 'chain_destroyed' && step.player === p.index;
        const color = chainColor(ratio, ch.defense);
        return (
          <div
            key={`chain-${p.index}`}
            className={`chain t${p.team} ${dead ? 'dead' : ''} ${hit ? 'hit' : ''} ${destroyed ? 'destroyed' : ''} ${ch.defense > 0 ? 'armored' : ''}`}
            style={pct(pos)}
          >
            <div className="chain-links" aria-hidden="true">
              {dead
                ? Array.from({ length: Math.min(10, Math.max(1, ch.maxDurability)) }).map((_, k) => <i key={k} className="link off" />)
                : Array.from({ length: ch.maxDurability }).map((_, k) => (
                    <i key={k} className={`link ${k < ch.durability ? 'on' : 'off'}`} style={k < ch.durability ? { background: color } : undefined} />
                  ))}
            </div>
            <div className="chain-label">
              {dead ? '💔 цепь разрушена' : `⛓ ${ch.durability}/${ch.maxDurability}`}
              {!dead && ch.defense > 0 && <span className="chain-def">🛡 {ch.defense}</span>}
            </div>
            {hit && (
              <div key={`${step.kind}-${p.index}`} className="floater dmg chain-floater">
                −{step.damage}
              </div>
            )}
          </div>
        );
      })}

      {/* Камни */}
      {view.players.map((p) => {
        const dead = !p.alive || !p.chain.intact;
        const st = p.stone;
        const emoColor = EMOTION_COLORS[st.emotion] ?? EMOTION_COLORS.neutral;
        const isYou = p.index === you;
        const color = isYou && look.customColor ? look.color : emoColor;
        const attacking = step?.kind === 'attack' && step.attacker === p.index && !step.dodged && !dead;
        const dodging = step?.kind === 'attack' && step.target === p.index && step.dodged;
        const reacting = step?.kind === 'reaction' && step.targets.includes(p.index);
        const stunned = step?.kind === 'stunned' && step.player === p.index;
        const floater = floaterFor(p.index);
        const myBadges = badges.filter((b) => b.target === p.index);
        const stoneStyle: CSSProperties = {
          background: `radial-gradient(circle at 34% 28%, ${color}, color-mix(in srgb, ${color} 45%, #10141f) 78%)`,
          transform: `scale(${isYou ? look.size : 1})`,
          boxShadow:
            isYou && look.glow
              ? `0 0 1.6cqw 0.5cqw ${look.glowColor}, 0 0.6cqw 1.2cqw rgba(0,0,0,.45)`
              : '0 0.6cqw 1.2cqw rgba(0,0,0,.45)',
        };
        const element = ELEMENT_INFO[st.element];
        return (
          <div
            key={`stone-${p.index}`}
            className={[
              'stone-wrap',
              `t${p.team}`,
              isYou ? 'you' : '',
              dead ? 'dead' : '',
              attacking ? 'attacking' : '',
              dodging ? 'dodging' : '',
              reacting ? 'reacting' : '',
              stunned ? 'stunned' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={pct(st.pos)}
          >
            {myBadges.length > 0 && (
              <div className="badges">
                {myBadges.map((b, i) => (
                  <span key={i} className={`badge ${b.tone}`}>
                    {b.text}
                  </span>
                ))}
              </div>
            )}
            <div className="stone" style={stoneStyle}>
              <span className="stone-face">{dead ? '×_×' : EMOTION_FACES[st.emotion]}</span>
              {st.element !== 'none' && !dead && (
                <span className="stone-element" title={element.name}>
                  {element.icon}
                </span>
              )}
              {p.statuses.stun > 0 && !dead && (
                <span className="stone-status stun" title="Оглушён: пропустит следующую атаку">
                  💫
                </span>
              )}
              {p.statuses.poison > 0 && (
                <span className="stone-status poison" title={`Отравление: ещё ${p.statuses.poison} раундов по −1 прочности`}>
                  ☠{p.statuses.poison}
                </span>
              )}
            </div>
            <div className="stone-name">
              <span className="stone-name-text">
                {p.name}
                {p.isBot && ' 🤖'}
                {isYou && ' (вы)'}
              </span>
              <span className="stone-stats">
                ⚔ {dead ? 0 : st.attackPower}
                {p.alive && p.positionTier !== 'mid' && !dead && (
                  <span className="tier-chip" title={TIER_INFO[p.positionTier].desc}>
                    {' '}
                    {TIER_INFO[p.positionTier].icon}
                  </span>
                )}
                {view.phase === 'select' && p.alive && view.submitted[p.index] && <span className="ready-check"> ✓</span>}
                {view.phase === 'position' && p.alive && view.positionChosen[p.index] && <span className="ready-check"> ✓</span>}
              </span>
            </div>
            {floater && (
              <div key={`${step?.kind}-${p.index}-f`} className={`floater ${floater.tone}`}>
                {floater.text}
              </div>
            )}
          </div>
        );
      })}

      {/* Вспышка сработавшей ловушки */}
      {trappedCell && <div key={`${step?.kind}-${trappedCell.x}-${trappedCell.y}`} className="trap-burst" style={pct(cellCenter(trappedCell))} />}

      {/* Подпись клетки при установке */}
      {placement && view.activeTrap && (
        <div className="placement-caption">
          🪤 {view.activeTrap.playerIndex === you ? 'Выберите зелёную клетку' : `${view.players[view.activeTrap.playerIndex]?.name ?? 'Игрок'} ставит ловушку…`}
          {view.activeTrap.remaining > 1 && ` (осталось: ${view.activeTrap.remaining})`}
          {view.activeTrap.playerIndex === you && cards[view.activeTrap.cardId] && ` · «${cards[view.activeTrap.cardId].name}»`}
        </div>
      )}
    </div>
  );
}
