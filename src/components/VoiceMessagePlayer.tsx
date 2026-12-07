import {Pause, Play} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';

interface VoiceMessagePlayerProps {
  messageId: string;
  mediaUrl: string;
  durationSec: number;
  isMine: boolean;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function VoiceMessagePlayer({
  messageId,
  mediaUrl,
  durationSec,
  isMine,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [speed, setSpeed] = useState<1 | 1.5>(1);

  const bars = useMemo(() => {
    const list: number[] = [];
    let seed = 0;
    for (let i = 0; i < messageId.length; i += 1) {
      seed = (seed * 31 + messageId.charCodeAt(i)) % 997;
    }
    for (let i = 0; i < 20; i += 1) {
      seed = (seed * 73 + 19) % 100;
      list.push(28 + (seed % 72));
    }
    return list;
  }, [messageId]);

  useEffect(() => {
    const audio = new Audio(mediaUrl);
    audioRef.current = audio;

    const onTimeUpdate = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSec || 1;
      setCurrentSec(audio.currentTime);
      setProgress(Math.min(100, (audio.currentTime / dur) * 100));
    };

    const onEnded = () => {
      setPlaying(false);
      setProgress(0);
      setCurrentSec(0);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audioRef.current = null;
    };
  }, [durationSec, mediaUrl]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.playbackRate = speed;
      await audio.play().catch(() => {});
      setPlaying(true);
    }
  };

  const toggleSpeed = () => {
    const next = speed === 1 ? 1.5 : 1;
    setSpeed(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  return (
    <div
      className={`px-3.5 py-2.5 rounded-2xl flex items-center gap-3 min-w-[235px] max-w-[290px] ${
        isMine
          ? 'bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950'
          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800'
      }`}
    >
      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition ${
          isMine
            ? 'bg-[#FFFC00] text-slate-950 dark:bg-slate-950 dark:text-[#FFFC00]'
            : 'bg-slate-900 text-white dark:bg-[#FFFC00] dark:text-slate-950'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 space-y-1.5 min-w-0">
        <div className="flex items-center gap-[3px] h-6">
          {bars.map((heightPct, idx) => {
            const barPct = ((idx + 1) / bars.length) * 100;
            const active = barPct <= progress;
            return (
              <span
                key={idx}
                style={{height: `${heightPct}%`}}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? isMine
                      ? 'bg-[#FFFC00] dark:bg-slate-950'
                      : 'bg-slate-900 dark:bg-[#FFFC00]'
                    : isMine
                      ? 'bg-white/30 dark:bg-slate-950/25'
                      : 'bg-slate-300 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono-num opacity-80">
          <span>{playing ? formatClock(currentSec) : formatClock(durationSec)}</span>
          <button
            type="button"
            onClick={toggleSpeed}
            className="font-bold hover:opacity-100 px-1"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}
