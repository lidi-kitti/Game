// Карточка для руки и превью в редакторе.
import { cardDescription, cardMeta } from '../shared/cards';
import { TYPE_INFO, type CardDef } from '../shared/types';

interface Props {
  card: CardDef;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  affordable?: boolean;
  onClick?: () => void;
  onHover?: (id: string | null) => void;
}

export function CardView({ card, selected, disabled, compact, affordable = true, onClick, onHover }: Props) {
  const meta = cardMeta(card);
  const typeInfo = TYPE_INFO[card.type] ?? TYPE_INFO.attack;
  const cls = ['game-card', `t-${card.type}`, selected ? 'selected' : '', disabled ? 'disabled' : '', compact ? 'compact' : '', affordable ? '' : 'unaffordable']
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={cls}
      style={{ ['--card-color' as string]: meta.typeColor }}
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => onHover?.(card.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(card.id)}
      onBlur={() => onHover?.(null)}
      disabled={disabled}
      aria-pressed={selected}
    >
      <span className="card-top">
        <span className="card-collection">{meta.collectionName}</span>
        <span className="card-cost" title="Стоимость в энергии">
          ⚡{card.cost}
        </span>
      </span>
      <span className="card-name">{card.name}</span>
      <span className="card-type">
        {typeInfo.icon} {meta.typeName}
      </span>
      <span className="card-desc">{cardDescription(card)}</span>
      <span className="card-foot">
        <span className="card-rarity" style={{ color: meta.rarityColor }}>
          ◆ {meta.rarityName}
        </span>
        {selected && <span className="card-picked">✓ выбрано</span>}
      </span>
    </button>
  );
}
