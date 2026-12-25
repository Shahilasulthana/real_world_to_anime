import React from 'react'
import { Palette, Sliders } from 'lucide-react'

const RESOLUTION_PRESETS = [
  { label: 'Fast (256px)', value: 256 },
  { label: 'Balanced (384px)', value: 384 },
  { label: 'High Detail (512px)', value: 512 },
]

export default function StyleSelector({
  styles,
  selectedStyle,
  onSelectStyle,
  maxEdge,
  onChangeMaxEdge,
}) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center gap-2">
        <Palette className="w-4 h-4 text-indigo-400" />
        <label htmlFor="anime-style" className="text-xs font-medium text-slate-400">
          Style
        </label>
        <select
          id="anime-style"
          value={selectedStyle}
          onChange={(e) => onSelectStyle(e.target.value)}
          className="rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-sm px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {styles.map((style) => (
            <option key={style.id} value={style.id} disabled={!style.available}>
              {style.name}
              {!style.available ? ' (Weights not installed)' : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <Sliders className="w-4 h-4 text-sky-400" />
        <label htmlFor="resolution-preset" className="text-xs font-medium text-slate-400">
          Quality
        </label>
        <select
          id="resolution-preset"
          value={maxEdge}
          onChange={(e) => onChangeMaxEdge(Number(e.target.value))}
          className="rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-sm px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          {RESOLUTION_PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value}>
              {preset.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
