import React, { useRef, useState, useEffect } from 'react'
import { Sparkles, Maximize2, Minimize2, Loader2 } from 'lucide-react'

export default function AnimePreview({
  canvasRef,
  isTransforming,
  isConnecting,
  hasFirstFrame,
  fps,
  latencyMs,
  activeStyleName,
}) {
  const containerRef = useRef(null)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = async () => {
    if (!containerRef.current) return
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      // Fullscreen may be blocked by browser policy; ignore silently
    }
  }

  return (
    <div
      ref={containerRef}
      className="flex flex-col rounded-2xl border border-indigo-500/30 bg-slate-900/70 overflow-hidden shadow-xl shadow-indigo-950/20"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80 bg-slate-900/90">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <h2 className="text-sm font-semibold tracking-wide text-slate-200">
            Anime World Preview
          </h2>
          {activeStyleName && (
            <span className="hidden sm:inline-block text-xs px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              {activeStyleName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isTransforming && (
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {fps.toFixed(1)} FPS
              </span>
              {latencyMs > 0 && (
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                  {Math.round(latencyMs)} ms
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Preview'}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      <div className="relative flex-1 aspect-video w-full bg-slate-950 flex items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          className={`w-full h-full object-contain ${
            hasFirstFrame ? 'block' : 'hidden'
          }`}
        />

        {!hasFirstFrame && (
          <div className="flex flex-col items-center justify-center text-center p-6 max-w-sm">
            {isConnecting || isTransforming ? (
              <>
                <Loader2 className="w-8 h-8 text-indigo-400 animate-spin mb-3" />
                <p className="text-sm font-medium text-slate-200">
                  {isConnecting
                    ? 'Connecting to AnimeGANv3 server...'
                    : 'Transforming first frame...'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Running real-time neural stylization on your camera feed.
                </p>
              </>
            ) : (
              <>
                <div className="w-12 h-12 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-3">
                  <Sparkles className="w-6 h-6 text-indigo-400" />
                </div>
                <p className="text-sm font-medium text-slate-300">
                  Anime Preview Ready
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Start your camera, then click &ldquo;Start Anime Transformation&rdquo; to
                  see your surroundings in anime style.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
