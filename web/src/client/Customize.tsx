// Кастомизация внешнего вида камня (хранится локально в браузере).
import { useState } from 'react';
import { DEFAULT_LOOK, loadLook, saveLook, type StoneLook } from './storage';

interface Props {
  onBack: () => void;
}

export function Customize({ onBack }: Props) {
  const [look, setLook] = useState<StoneLook>(() => loadLook());
  const [savedMsg, setSavedMsg] = useState('');

  const update = <K extends keyof StoneLook>(key: K, value: StoneLook[K]) => {
    setLook((l) => ({ ...l, [key]: value }));
    setSavedMsg('');
  };

  const save = () => {
    saveLook(look);
    setSavedMsg('Сохранено — ваш камень в бою будет выглядеть так');
  };

  const reset = () => {
    setLook({ ...DEFAULT_LOOK });
    saveLook(DEFAULT_LOOK);
    setSavedMsg('Настройки сброшены');
  };

  const previewColor = look.customColor ? look.color : '#bfc7d9';
  return (
    <div className="screen customize">
      <header className="page-head">
        <button type="button" className="btn ghost" onClick={onBack}>
          ← В меню
        </button>
        <h2>Кастомизация камня</h2>
        <div />
      </header>

      <div className="customize-grid">
        <section className="panel">
          <label className="checkbox">
            <input type="checkbox" checked={look.customColor} onChange={(e) => update('customColor', e.target.checked)} /> Свой цвет камня
          </label>
          <label className="field">
            <span className="field-label">Цвет камня</span>
            <div className="color-row">
              <input type="color" value={look.color} onChange={(e) => update('color', e.target.value)} disabled={!look.customColor} />
              <code>{look.color}</code>
            </div>
          </label>

          <label className="checkbox">
            <input type="checkbox" checked={look.glow} onChange={(e) => update('glow', e.target.checked)} /> Свечение вокруг камня
          </label>
          <label className="field">
            <span className="field-label">Цвет свечения</span>
            <div className="color-row">
              <input type="color" value={look.glowColor} onChange={(e) => update('glowColor', e.target.value)} disabled={!look.glow} />
              <code>{look.glowColor}</code>
            </div>
          </label>

          <label className="field">
            <span className="field-label">Размер камня: {Math.round(look.size * 100)}%</span>
            <input type="range" min={0.7} max={1.3} step={0.01} value={look.size} onChange={(e) => update('size', Number(e.target.value))} />
          </label>

          <div className="form-actions">
            <button type="button" className="btn primary" onClick={save}>
              Сохранить
            </button>
            <button type="button" className="btn ghost" onClick={reset}>
              Сбросить
            </button>
          </div>
          {savedMsg && <div className="saved-msg">✓ {savedMsg}</div>}
        </section>

        <section className="panel preview-panel">
          <h4 className="panel-subtitle">Превью</h4>
          <div className="stone-preview-stage">
            <div
              className="stone-preview"
              style={{
                background: `radial-gradient(circle at 34% 28%, ${previewColor}, color-mix(in srgb, ${previewColor} 45%, #10141f) 78%)`,
                transform: `scale(${look.size})`,
                boxShadow: look.glow ? `0 0 36px 12px ${look.glowColor}, 0 12px 24px rgba(0,0,0,.45)` : '0 12px 24px rgba(0,0,0,.45)',
              }}
            >
              <span>•_•</span>
            </div>
          </div>
          <div className="editor-note">
            Цвет и свечение применяются только к вашему камню и видны всем игрокам в бою. В эмоциях (ярость, испуг, заморозка) камень
            меняет цвет, чтобы было понятно состояние.
          </div>
        </section>
      </div>
    </div>
  );
}
