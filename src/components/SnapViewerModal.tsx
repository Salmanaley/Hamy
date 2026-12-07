import {ChevronLeft, ChevronRight, Eye, Lock, X} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {getStoryTheme} from '../data/storyThemes';
import {Avatar} from './Avatar';

export interface ViewerSlide {
  id: string;
  mediaUrl: string;
  caption: string;
  authorName: string;
  authorAvatar: string;
  subtitle: string;
  durationSec: number;
  viewCount?: number;
  mediaKind?: 'image' | 'video' | 'text';
  textBody?: string;
  bgTheme?: string;
  isOneViewText?: boolean;
}

interface SnapViewerModalProps {
  slides: ViewerSlide[];
  initialIndex?: number;
  onSlideShown?: (slide: ViewerSlide) => void;
  onClose: () => void;
}

export function SnapViewerModal({
  slides,
  initialIndex = 0,
  onSlideShown,
  onClose,
}: SnapViewerModalProps) {
  const [index, setIndex] = useState(initialIndex);
  const [progress, setProgress] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const reportedRef = useRef<Set<string>>(new Set());

  const current = slides[index];
  const kind = current?.mediaKind ?? 'image';
  const durationMs = current ? (current.durationSec > 0 ? current.durationSec * 1000 : 12000) : 5000;

  useEffect(() => {
    if (!current) return;
    setMediaError(false);
    setProgress(0);

    if (onSlideShown && !reportedRef.current.has(current.id)) {
      reportedRef.current.add(current.id);
      onSlideShown(current);
    }

    if (current.durationSec === 0 || kind === 'video' || current.isOneViewText) {
      setProgress(100);
      return;
    }

    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgress(pct);
      if (elapsed >= durationMs) {
        if (index < slides.length - 1) {
          setIndex((i) => i + 1);
        } else {
          onClose();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [current, durationMs, index, kind, onClose, onSlideShown, slides.length]);

  if (!current) return null;

  const textTheme = getStoryTheme(current.bgTheme);

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-6">
      <div className="relative w-full h-full sm:max-w-[430px] sm:max-h-[820px] sm:rounded-3xl overflow-hidden bg-slate-950 border border-white/10 shadow-2xl">
        {kind === 'text' ? (
          current.isOneViewText ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-7 bg-gradient-to-b from-slate-900 via-slate-950 to-black text-white">
              <div className="w-12 h-12 rounded-2xl bg-[#FFFC00]/15 text-[#FFFC00] flex items-center justify-center mb-5">
                <Lock className="w-6 h-6" />
              </div>
              <p className="text-xs uppercase tracking-widest text-[#FFFC00] font-semibold mb-3">
                1x Secret Message
              </p>
              <div className="w-full max-h-[60%] overflow-y-auto bg-white/5 border border-white/10 rounded-2xl p-5 text-center">
                <p className="text-base sm:text-lg font-medium leading-relaxed whitespace-pre-wrap break-words">
                  {current.textBody || current.caption}
                </p>
              </div>
              <p className="text-xs text-white/55 mt-4 text-center">
                Once closed, this message cannot be opened again.
              </p>
            </div>
          ) : (
            <div
              className={`w-full h-full flex flex-col items-center justify-center p-8 text-center ${textTheme.cardClass} ${textTheme.textClass}`}
            >
              <div className="w-full max-h-[62%] overflow-y-auto px-2">
                <p className="font-display text-2xl sm:text-3xl font-extrabold leading-snug whitespace-pre-wrap break-words">
                  {current.textBody || current.caption}
                </p>
              </div>
            </div>
          )
        ) : kind === 'video' ? (
          !mediaError ? (
            <video
              src={current.mediaUrl}
              controls
              autoPlay
              playsInline
              onEnded={() => {
                if (index < slides.length - 1) setIndex((i) => i + 1);
                else onClose();
              }}
              onError={() => setMediaError(true)}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white/80 bg-slate-900">
              <p className="font-display font-bold text-lg">Video is currently unavailable</p>
              <p className="text-xs text-white/60 mt-1">{current.caption}</p>
            </div>
          )
        ) : !mediaError ? (
          <img
            src={current.mediaUrl}
            alt={current.caption || current.authorName}
            referrerPolicy="no-referrer"
            onError={() => setMediaError(true)}
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white/80 bg-slate-900">
            <p className="font-display font-bold text-lg">Photo could not be loaded</p>
            <p className="text-xs text-white/60 mt-1">{current.caption}</p>
          </div>
        )}

        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 to-transparent pointer-events-none" />
        {kind !== 'video' && (
          <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
        )}

        {/* Progress Bars */}
        <div className="absolute top-3 left-3 right-3 flex items-center gap-1.5 z-20">
          {slides.map((s, i) => {
            const widthPct = i < index ? 100 : i === index ? progress : 0;
            return (
              <div key={s.id} className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-[#FFFC00] transition-none"
                  style={{width: `${widthPct}%`}}
                />
              </div>
            );
          })}
        </div>

        {/* Header */}
        <div className="absolute top-7 left-4 right-4 flex items-center justify-between text-white z-20">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={current.authorAvatar} name={current.authorName} size="sm" hasStoryRing />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{current.authorName}</p>
              <p className="text-xs text-white/75 truncate">{current.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {current.durationSec > 0 && kind === 'image' && (
              <span className="font-mono-num text-xs text-white/90">
                {Math.max(1, Math.ceil(((100 - progress) / 100) * current.durationSec))}s
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-11 h-11 rounded-full bg-black/55 flex items-center justify-center hover:bg-black/80 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Left / Right Tap Zones */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous"
              onClick={() => (index > 0 ? setIndex(index - 1) : onClose())}
              className="absolute inset-y-20 left-0 w-1/3 z-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition"
            >
              <span className="w-9 h-9 rounded-full bg-black/50 flex items-center justify-center text-white">
                <ChevronLeft className="w-5 h-5" />
              </span>
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => (index < slides.length - 1 ? setIndex(index + 1) : onClose())}
              className="absolute inset-y-20 right-0 w-1/3 z-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition"
            >
              <span className="w-9 h-9 rounded-full bg-black/50 flex items-center justify-center text-white">
                <ChevronRight className="w-5 h-5" />
              </span>
            </button>
          </>
        )}

        {/* Caption & Footer */}
        {(current.caption || typeof current.viewCount === 'number') && !current.isOneViewText && (
          <div
            className={`absolute left-4 right-4 z-20 space-y-3 pointer-events-none ${
              kind === 'video' ? 'bottom-16' : 'bottom-6'
            }`}
          >
            {current.caption && kind !== 'text' && (
              <div className="bg-black/65 backdrop-blur-sm text-white text-sm px-4 py-2.5 rounded-xl text-center">
                {current.caption}
              </div>
            )}
            {typeof current.viewCount === 'number' && (
              <div className="flex items-center justify-center gap-1.5 text-xs text-white/80 font-mono-num">
                <Eye className="w-3.5 h-3.5" />
                <span>{current.viewCount} views</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
