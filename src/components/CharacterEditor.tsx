import { useState } from 'react';
import { X, Check } from 'lucide-react';
import type { AccessoryType, CharacterConfig, HairStyle, OutfitStyle } from '../shared/types';
import { ACCESSORIES, HAIR_STYLES, OUTFIT_STYLES, sanitizeNickname } from '../shared/validation';

const SKIN_SWATCHES = ['#f0d1b8', '#e0b898', '#c6906d', '#9b6b4c', '#6e4730'];
const HAIR_SWATCHES = ['#1e1815', '#2c1f18', '#5c3c28', '#9b6c43', '#c8a878', '#8a3e2c', '#4a5568'];
const OUTFIT_SWATCHES = ['#b8603a', '#4b5e4c', '#3c4a5c', '#c8b69e', '#6f4b44', '#262423', '#a67b43'];
const PANTS_SWATCHES = ['#2c3038', '#3c342e', '#4d5d6b', '#5a5046', '#1c1c1e'];
const SHOE_SWATCHES = ['#d9d2c7', '#2b2623', '#8b5239', '#4a5648'];

interface CharacterEditorProps {
  initialNickname: string;
  initialConfig: CharacterConfig;
  onClose: () => void;
  onSave: (nickname: string, config: CharacterConfig) => void;
  onLivePreview?: (config: CharacterConfig) => void;
}

function SwatchRow({
  label,
  colors,
  value,
  onChange,
}: {
  label: string;
  colors: string[];
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-[#cbbdad]">{label}</span>
      <div className="flex flex-wrap gap-2">
        {colors.map((hex) => {
          const active = value.toLowerCase() === hex.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              onClick={() => onChange(hex)}
              aria-label={`${label} color ${hex}`}
              className="w-7 h-7 rounded-full cursor-pointer transition-transform hover:scale-110"
              style={{
                backgroundColor: hex,
                border: active ? '2px solid #f6f0e8' : '2px solid rgba(255,255,255,0.16)',
                boxShadow: active ? '0 0 0 2px #d98a4e' : 'none',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function CharacterEditor({
  initialNickname,
  initialConfig,
  onClose,
  onSave,
  onLivePreview,
}: CharacterEditorProps) {
  const [nickname, setNickname] = useState(initialNickname);
  const [config, setConfig] = useState<CharacterConfig>(initialConfig);
  const [savedNotice, setSavedNotice] = useState(false);

  const patch = (next: Partial<CharacterConfig>) => {
    const updated = { ...config, ...next };
    setConfig(updated);
    onLivePreview?.(updated);
  };

  const handleSave = () => {
    const clean = sanitizeNickname(nickname);
    onSave(clean, config);
    setSavedNotice(true);
    window.setTimeout(() => {
      setSavedNotice(false);
      onClose();
    }, 350);
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-50 w-full max-w-[360px] flex flex-col bg-[#191411] border-l border-[#f6f0e8]/12 text-[#f6f0e8] animate-panel-in"
      role="dialog"
      aria-label="Character Customization"
    >
      <div className="px-5 py-4 border-b border-[#f6f0e8]/10 flex items-center justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold">Your Character</h2>
          <p className="text-xs text-[#9c8c7c]">Changes are saved automatically for next visit.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close character customization"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto van-scroll p-5 flex flex-col gap-5">
        <div>
          <label htmlFor="char-nickname" className="block text-xs text-[#cbbdad] mb-1.5">Display nickname</label>
          <input
            id="char-nickname"
            type="text"
            maxLength={20}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] focus:border-[#e8a468] focus:outline-none"
          />
        </div>

        <SwatchRow label="Skin tone" colors={SKIN_SWATCHES} value={config.skinColor} onChange={(skinColor) => patch({ skinColor })} />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-[#cbbdad]">Hair style</span>
          <div className="grid grid-cols-3 gap-1.5">
            {HAIR_STYLES.map((style: HairStyle) => (
              <button
                key={style}
                type="button"
                onClick={() => patch({ hairStyle: style })}
                className={`min-h-[38px] rounded-lg text-xs font-medium capitalize cursor-pointer border transition-colors ${
                  config.hairStyle === style
                    ? 'bg-[#d98a4e] text-[#14100e] border-[#d98a4e]'
                    : 'bg-[#231c18] text-[#cbbdad] border-[#f6f0e8]/10 hover:text-[#f6f0e8]'
                }`}
              >
                {style}
              </button>
            ))}
          </div>
        </div>

        <SwatchRow label="Hair color" colors={HAIR_SWATCHES} value={config.hairColor} onChange={(hairColor) => patch({ hairColor })} />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-[#cbbdad]">Outfit</span>
          <div className="grid grid-cols-2 gap-1.5">
            {OUTFIT_STYLES.map((style: OutfitStyle) => (
              <button
                key={style}
                type="button"
                onClick={() => patch({ outfitStyle: style })}
                className={`min-h-[38px] rounded-lg text-xs font-medium capitalize cursor-pointer border transition-colors ${
                  config.outfitStyle === style
                    ? 'bg-[#d98a4e] text-[#14100e] border-[#d98a4e]'
                    : 'bg-[#231c18] text-[#cbbdad] border-[#f6f0e8]/10 hover:text-[#f6f0e8]'
                }`}
              >
                {style}
              </button>
            ))}
          </div>
        </div>

        <SwatchRow label="Top color" colors={OUTFIT_SWATCHES} value={config.outfitColor} onChange={(outfitColor) => patch({ outfitColor })} />
        <SwatchRow label="Pants color" colors={PANTS_SWATCHES} value={config.pantsColor} onChange={(pantsColor) => patch({ pantsColor })} />
        <SwatchRow label="Shoes color" colors={SHOE_SWATCHES} value={config.shoeColor} onChange={(shoeColor) => patch({ shoeColor })} />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-[#cbbdad]">Accessory</span>
          <div className="grid grid-cols-3 gap-1.5">
            {ACCESSORIES.map((acc: AccessoryType) => (
              <button
                key={acc}
                type="button"
                onClick={() => patch({ accessory: acc })}
                className={`min-h-[38px] rounded-lg text-xs font-medium capitalize cursor-pointer border transition-colors ${
                  config.accessory === acc
                    ? 'bg-[#d98a4e] text-[#14100e] border-[#d98a4e]'
                    : 'bg-[#231c18] text-[#cbbdad] border-[#f6f0e8]/10 hover:text-[#f6f0e8]'
                }`}
              >
                {acc}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-[#f6f0e8]/10">
        <button
          type="button"
          onClick={handleSave}
          className="w-full min-h-[44px] rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          {savedNotice ? <><Check className="w-4 h-4" /> Saved</> : 'Save Character'}
        </button>
      </div>
    </div>
  );
}
