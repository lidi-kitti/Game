// Редактор карт: форма → JSON → проверка → сохранение в localStorage, импорт/экспорт.
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { MAX_CUSTOM_CARDS, TRAP_ICONS, TRAP_LABELS, cardDescription, generateDescription, normalizeCard } from '../shared/cards';
import {
  ELEMENT_INFO,
  RARITY_INFO,
  TYPE_INFO,
  type CardDef,
  type CardEffects,
  type CardType,
  type Collection,
  type ElementType,
  type Rarity,
  type TargetBlock,
  type TrapEffectType,
} from '../shared/types';
import { CardView } from './CardView';
import { loadCustomCards, saveCustomCards } from './storage';

interface Props {
  onBack: () => void;
  onNotice: (message: string) => void;
}

interface FormState {
  id: string;
  name: string;
  type: CardType;
  collection: Collection;
  rarity: Rarity;
  cost: number;
  description: string;
  selfAttack: number;
  selfDefense: number;
  selfDurability: number;
  selfHeal: number;
  selfChainPenalty: number;
  selfDodge: number;
  selfElement: ElementType;
  allyAttack: number;
  allyPenalty: number;
  allyElement: ElementType;
  enemyDamage: number;
  enemyPoison: number;
  aoeEnemy: number;
  aoeSelf: number;
  transfer: number;
  swap: boolean;
  cleanseRadius: number;
  trapType: TrapEffectType | 'none';
  trapValue: number;
}

const EMPTY_FORM: FormState = {
  id: '',
  name: '',
  type: 'attack',
  collection: 'stone',
  rarity: 'common',
  cost: 1,
  description: '',
  selfAttack: 0,
  selfDefense: 0,
  selfDurability: 0,
  selfHeal: 0,
  selfChainPenalty: 0,
  selfDodge: 0,
  selfElement: 'none',
  allyAttack: 0,
  allyPenalty: 0,
  allyElement: 'none',
  enemyDamage: 0,
  enemyPoison: 0,
  aoeEnemy: 0,
  aoeSelf: 0,
  transfer: 0,
  swap: false,
  cleanseRadius: 0,
  trapType: 'none',
  trapValue: 3,
};

const ELEMENT_OPTIONS: ElementType[] = ['none', 'fire', 'water', 'stone', 'poison', 'ice'];
const TRAP_OPTIONS: (TrapEffectType | 'none')[] = ['none', 'chain_damage', 'attack_reduce', 'slow', 'poison', 'stun', 'tripwire', 'damage'];

function buildCardObject(f: FormState): Record<string, unknown> {
  const effects: CardEffects = {};
  const self: TargetBlock = {};
  if (f.selfAttack > 0) self.attack_boost = f.selfAttack;
  if (f.selfDefense > 0) self.defense_boost = f.selfDefense;
  if (f.selfDurability > 0) self.durability_boost = f.selfDurability;
  if (f.selfHeal > 0) self.heal = f.selfHeal;
  if (f.selfChainPenalty > 0) self.chain_penalty = -f.selfChainPenalty;
  if (f.selfDodge > 0) self.dodge_boost = f.selfDodge;
  if (f.selfElement !== 'none') self.element = f.selfElement;
  if (Object.keys(self).length > 0) effects.self = self;

  const ally: TargetBlock = {};
  if (f.allyAttack > 0) ally.attack_boost = f.allyAttack;
  if (f.allyPenalty > 0) ally.health_penalty = -f.allyPenalty;
  if (f.allyElement !== 'none') ally.element = f.allyElement;
  if (Object.keys(ally).length > 0) effects.ally = ally;

  if (f.enemyDamage > 0 || f.enemyPoison > 0) {
    const enemies: TargetBlock = {};
    if (f.enemyDamage > 0) enemies.damage = f.enemyDamage;
    if (f.enemyPoison > 0) enemies.poison = f.enemyPoison;
    effects.enemies = enemies;
  }
  if (f.aoeEnemy > 0 || f.aoeSelf > 0) {
    effects.aoe = { enemy_chain_damage: f.aoeEnemy, self_chain_damage: f.aoeSelf };
  }
  if (f.transfer > 0) effects.transfer_defense = { amount: f.transfer };
  if (f.swap) effects.swap_positions = true;
  if (f.cleanseRadius > 0) effects.cleanse = { radius: f.cleanseRadius, clear_statuses: true };
  if (f.trapType !== 'none') effects.trap = { effect_type: f.trapType, value: f.trapValue };

  return {
    id: f.id.trim(),
    name: f.name.trim(),
    type: f.type,
    collection: f.collection,
    description: f.description.trim(),
    icon: '',
    effects,
    rarity: f.rarity,
    cost: f.cost,
  };
}

function cardToForm(card: CardDef): FormState {
  const fx = card.effects ?? {};
  const self = fx.self ?? {};
  const ally = fx.ally ?? {};
  const enemies = fx.enemies ?? {};
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.abs(Math.round(v)) : 0);
  return {
    ...EMPTY_FORM,
    id: card.id,
    name: card.name,
    type: card.type,
    collection: card.collection,
    rarity: card.rarity,
    cost: card.cost,
    description: card.description,
    selfAttack: n(self.attack_boost),
    selfDefense: n(self.defense_boost),
    selfDurability: n(self.durability_boost),
    selfHeal: n(self.heal),
    selfChainPenalty: n(self.chain_penalty ?? self.health_penalty),
    selfDodge: n(self.dodge_boost),
    selfElement: (typeof self.element === 'string' ? self.element : 'none') as ElementType,
    allyAttack: n(ally.attack_boost),
    allyPenalty: n(ally.health_penalty ?? ally.chain_penalty),
    allyElement: (typeof ally.element === 'string' ? ally.element : 'none') as ElementType,
    enemyDamage: n(enemies.damage),
    enemyPoison: n(enemies.poison),
    aoeEnemy: n(fx.aoe?.enemy_chain_damage),
    aoeSelf: n(fx.aoe?.self_chain_damage),
    transfer: n(fx.transfer_defense?.amount),
    swap: !!fx.swap_positions,
    cleanseRadius: fx.cleanse ? n(fx.cleanse.radius ?? 2) || 2 : 0,
    trapType: fx.trap ? ((typeof fx.trap.effect_type === 'string' ? fx.trap.effect_type : 'damage') as TrapEffectType) : 'none',
    trapValue: fx.trap ? n(fx.trap.value ?? fx.trap.damage ?? 2) || 2 : 3,
  };
}

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CardEditor({ onBack, onNotice }: Props) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saved, setSaved] = useState<CardDef[]>(() => loadCustomCards());
  const fileRef = useRef<HTMLInputElement | null>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const raw = useMemo(() => buildCardObject(form), [form]);
  const validation = useMemo(() => normalizeCard(raw), [raw]);
  const errors = useMemo(() => {
    const list = [...validation.errors];
    if (form.type === 'trap' && form.trapType === 'none') list.push('Для типа «Ловушка» выберите эффект ловушки');
    if (form.type === 'cleanse' && form.cleanseRadius <= 0) list.push('Для типа «Очищение» укажите радиус больше 0');
    if (Object.keys(raw.effects as object).length === 0) list.push('Карта ничего не делает — задайте хотя бы один эффект');
    return list;
  }, [validation.errors, form.type, form.trapType, form.cleanseRadius, raw.effects]);

  const previewCard: CardDef | null = validation.card
    ? { ...validation.card, description: validation.card.description || generateDescription(validation.card) }
    : null;

  const save = () => {
    if (!validation.card || errors.length > 0) return;
    const card = validation.card;
    const next = saved.some((c) => c.id === card.id) ? saved.map((c) => (c.id === card.id ? card : c)) : [...saved, card];
    if (next.length > MAX_CUSTOM_CARDS) {
      onNotice(`Достигнут лимит пользовательских карт (${MAX_CUSTOM_CARDS})`);
      return;
    }
    saveCustomCards(next);
    setSaved(next);
    onNotice(`Карта «${card.name}» сохранена. Она попадёт в новую комнату, которую вы создадите.`);
  };

  const removeCard = (id: string) => {
    const next = saved.filter((c) => c.id !== id);
    saveCustomCards(next);
    setSaved(next);
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      let added = 0;
      let rejected = 0;
      let next = saved.slice();
      for (const item of items) {
        const { card, errors: errs } = normalizeCard(item);
        if (!card || errs.length > 0) {
          rejected += 1;
          continue;
        }
        next = next.some((c) => c.id === card.id) ? next.map((c) => (c.id === card.id ? card : c)) : [...next, card];
        added += 1;
      }
      next = next.slice(0, MAX_CUSTOM_CARDS);
      saveCustomCards(next);
      setSaved(next);
      onNotice(`Импорт: добавлено ${added}${rejected ? `, отклонено ${rejected}` : ''}`);
    } catch {
      onNotice('Не удалось прочитать JSON-файл');
    }
  };

  return (
    <div className="screen editor">
      <header className="page-head">
        <button type="button" className="btn ghost" onClick={onBack}>
          ← В меню
        </button>
        <h2>Редактор карт</h2>
        <div className="head-actions">
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onImportFile} />
          <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
            📥 Импорт JSON
          </button>
          {saved.length > 0 && (
            <button type="button" className="btn small ghost" onClick={() => downloadJson('lob-v-lob-cards.json', saved)}>
              📤 Экспорт всех ({saved.length})
            </button>
          )}
        </div>
      </header>

      <div className="editor-grid">
        <section className="panel editor-form">
          <div className="form-grid">
            <label className="field">
              <span className="field-label">ID (snake_case)</span>
              <input className="input" value={form.id} onChange={(e) => set('id', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40))} placeholder="my_card" />
            </label>
            <label className="field">
              <span className="field-label">Название</span>
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value.slice(0, 40))} placeholder="Моя карта" />
            </label>
            <label className="field">
              <span className="field-label">Тип</span>
              <select className="input" value={form.type} onChange={(e) => set('type', e.target.value as CardType)}>
                {(Object.keys(TYPE_INFO) as CardType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_INFO[t].icon} {TYPE_INFO[t].name} ({t})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Коллекция</span>
              <select className="input" value={form.collection} onChange={(e) => set('collection', e.target.value as Collection)}>
                <option value="stone">Камень</option>
                <option value="chain">Цепь</option>
                <option value="special">Спец.</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Редкость</span>
              <select className="input" value={form.rarity} onChange={(e) => set('rarity', e.target.value as Rarity)}>
                {(Object.keys(RARITY_INFO) as Rarity[]).map((r) => (
                  <option key={r} value={r}>
                    {RARITY_INFO[r].name}
                  </option>
                ))}
              </select>
            </label>
            <NumField label="Стоимость (энергия)" value={form.cost} onChange={(v) => set('cost', v)} max={6} />
          </div>

          <label className="field">
            <span className="field-label">Описание (если пусто — сгенерируется из эффектов)</span>
            <textarea className="input textarea" value={form.description} onChange={(e) => set('description', e.target.value.slice(0, 400))} rows={2} placeholder={previewCard ? cardDescription(previewCard) : 'Что делает карта'} />
          </label>

          <div className="fx-section">
            <h4>🪨 Себе (камень и цепь)</h4>
            <div className="form-grid nums">
              <NumField label="+ атака" value={form.selfAttack} onChange={(v) => set('selfAttack', v)} />
              <NumField label="+ защита цепи" value={form.selfDefense} onChange={(v) => set('selfDefense', v)} />
              <NumField label="+ прочность цепи" value={form.selfDurability} onChange={(v) => set('selfDurability', v)} />
              <NumField label="лечение цепи" value={form.selfHeal} onChange={(v) => set('selfHeal', v)} />
              <NumField label="− своя цепь (штраф)" value={form.selfChainPenalty} onChange={(v) => set('selfChainPenalty', v)} />
              <NumField label="+ % уклонения" value={form.selfDodge} onChange={(v) => set('selfDodge', v)} max={50} />
              <label className="field">
                <span className="field-label">Стихия</span>
                <select className="input" value={form.selfElement} onChange={(e) => set('selfElement', e.target.value as ElementType)}>
                  {ELEMENT_OPTIONS.map((el) => (
                    <option key={el} value={el}>
                      {el === 'none' ? '— нет —' : `${ELEMENT_INFO[el].icon} ${ELEMENT_INFO[el].name}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="fx-section">
            <h4>🤝 Союзнику</h4>
            <div className="form-grid nums">
              <NumField label="+ атака" value={form.allyAttack} onChange={(v) => set('allyAttack', v)} />
              <NumField label="− цепь союзника (штраф)" value={form.allyPenalty} onChange={(v) => set('allyPenalty', v)} />
              <label className="field">
                <span className="field-label">Стихия</span>
                <select className="input" value={form.allyElement} onChange={(e) => set('allyElement', e.target.value as ElementType)}>
                  {ELEMENT_OPTIONS.map((el) => (
                    <option key={el} value={el}>
                      {el === 'none' ? '— нет —' : `${ELEMENT_INFO[el].icon} ${ELEMENT_INFO[el].name}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="fx-section">
            <h4>⚔️ Врагам</h4>
            <div className="form-grid nums">
              <NumField label="урон цепи (каждому)" value={form.enemyDamage} onChange={(v) => set('enemyDamage', v)} />
              <NumField label="отравление (каждому)" value={form.enemyPoison} onChange={(v) => set('enemyPoison', v)} />
              <NumField label="AoE: урон всем врагам" value={form.aoeEnemy} onChange={(v) => set('aoeEnemy', v)} />
              <NumField label="AoE: урон своей цепи" value={form.aoeSelf} onChange={(v) => set('aoeSelf', v)} />
            </div>
          </div>

          <div className="fx-section">
            <h4>✨ Команда и особые эффекты</h4>
            <div className="form-grid nums">
              <NumField label="передать прочности союзнику" value={form.transfer} onChange={(v) => set('transfer', v)} />
              <NumField label="радиус очищения (0 = нет)" value={form.cleanseRadius} onChange={(v) => set('cleanseRadius', v)} max={6} />
              <label className="field">
                <span className="field-label">Эффект ловушки</span>
                <select className="input" value={form.trapType} onChange={(e) => set('trapType', e.target.value as TrapEffectType | 'none')}>
                  {TRAP_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t === 'none' ? '— нет —' : `${TRAP_ICONS[t]} ${TRAP_LABELS[t]}`}
                    </option>
                  ))}
                </select>
              </label>
              <NumField label="значение ловушки" value={form.trapValue} onChange={(v) => set('trapValue', Math.max(1, v))} />
            </div>
            <label className="checkbox">
              <input type="checkbox" checked={form.swap} onChange={(e) => set('swap', e.target.checked)} /> Обмен позициями с ближайшим врагом
            </label>
          </div>

          {errors.length > 0 && form.id.length + form.name.length > 0 && (
            <ul className="form-errors">
              {errors.map((err, i) => (
                <li key={i}>⚠ {err}</li>
              ))}
            </ul>
          )}

          <div className="form-actions">
            <button type="button" className="btn primary big" disabled={!validation.card || errors.length > 0} onClick={save}>
              💾 Сохранить карту
            </button>
            <button type="button" className="btn ghost" onClick={() => setForm(EMPTY_FORM)}>
              Очистить форму
            </button>
          </div>
        </section>

        <aside className="editor-side">
          <section className="panel">
            <h4 className="panel-subtitle">Превью</h4>
            <div className="editor-preview">
              {previewCard ? <CardView card={previewCard} compact /> : <div className="editor-empty">Заполните ID, название и эффекты — здесь появится карта.</div>}
            </div>
            <pre className="json-preview">{JSON.stringify(raw, null, 2)}</pre>
          </section>

          <section className="panel">
            <h4 className="panel-subtitle">Мои карты ({saved.length}/{MAX_CUSTOM_CARDS})</h4>
            {saved.length === 0 ? (
              <div className="editor-empty">Сохранённых карт пока нет.</div>
            ) : (
              <ul className="saved-cards">
                {saved.map((c) => (
                  <li key={c.id}>
                    <div className="saved-info">
                      <b>{c.name}</b>
                      <span>
                        {TYPE_INFO[c.type]?.icon} {c.id} · ⚡{c.cost}
                      </span>
                    </div>
                    <div className="saved-actions">
                      <button type="button" className="btn tiny" onClick={() => setForm(cardToForm(c))} title="Загрузить в форму">
                        ✏️
                      </button>
                      <button type="button" className="btn tiny" onClick={() => downloadJson(`${c.id}.json`, c)} title="Скачать JSON">
                        📤
                      </button>
                      <button type="button" className="btn tiny danger" onClick={() => removeCard(c.id)} title="Удалить">
                        🗑
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="editor-note">
              Формат JSON совместим с Godot-версией. Сохранённые карты попадают в пул новых комнат, которые создаёте вы (включая
              «Играть с ботами»); друзья получат их вместе с комнатой.
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange, max = 20 }: { label: string; value: number; onChange: (v: number) => void; max?: number }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        className="input"
        type="number"
        min={0}
        max={max}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          onChange(Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
        }}
      />
    </label>
  );
}
