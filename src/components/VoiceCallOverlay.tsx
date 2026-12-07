import {Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2} from 'lucide-react';
import type {RefObject} from 'react';
import type {ActiveCallSession, CallState} from '../hooks/useVoiceChat';
import {Avatar} from './Avatar';

interface VoiceCallOverlayProps {
  callState: CallState;
  session: ActiveCallSession | null;
  isMuted: boolean;
  isCameraOff: boolean;
  elapsedSec: number;
  remoteAudioRef: RefObject<HTMLAudioElement | null>;
  localVideoRef: RefObject<HTMLVideoElement | null>;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VoiceCallOverlay({
  callState,
  session,
  isMuted,
  isCameraOff,
  elapsedSec,
  remoteAudioRef,
  localVideoRef,
  remoteVideoRef,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleCamera,
}: VoiceCallOverlayProps) {
  const isVideo = session?.mode === 'video';

  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {callState !== 'idle' && session && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-md bg-slate-950/95 backdrop-blur-xl text-white border border-white/15 rounded-2xl p-4 shadow-2xl space-y-3">
          {isVideo && callState === 'connected' && (
            <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900 border border-white/10">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="absolute bottom-2 right-2 w-24 h-32 rounded-lg object-cover border border-white/25 bg-black shadow-lg"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar src={session.peerAvatar} name={session.peerName} size="md" hasStoryRing />
              <div className="min-w-0">
                <p className="font-display font-bold text-sm truncate">{session.peerName}</p>
                <p className="text-xs text-slate-300 font-mono-num flex items-center gap-1.5">
                  {isVideo ? (
                    <Video className="w-3.5 h-3.5 text-[#FFFC00]" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#FFFC00]" />
                  )}
                  <span>
                    {callState === 'incoming'
                      ? isVideo
                        ? 'Incoming video call...'
                        : 'Incoming voice call...'
                      : callState === 'calling'
                        ? isVideo
                          ? 'Calling (video)...'
                          : 'Calling...'
                        : `Connected · ${formatDuration(elapsedSec)}`}
                  </span>
                </p>
              </div>
            </div>

            {callState === 'incoming' ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onReject}
                  aria-label="Decline call"
                  className="w-11 h-11 rounded-full bg-rose-600 text-white flex items-center justify-center hover:bg-rose-500 transition"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={onAccept}
                  aria-label="Accept call"
                  className="w-11 h-11 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center hover:bg-emerald-400 transition animate-pulse"
                >
                  <Phone className="w-5 h-5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                {isVideo && (
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition ${
                      isCameraOff
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-white hover:bg-slate-700'
                    }`}
                  >
                    {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition ${
                    isMuted
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={onHangup}
                  aria-label="End call"
                  className="w-11 h-11 rounded-full bg-rose-600 text-white flex items-center justify-center hover:bg-rose-500 transition"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
