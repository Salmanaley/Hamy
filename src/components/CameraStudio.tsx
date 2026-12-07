import {
  Camera,
  Check,
  Clock,
  Eraser,
  FlipHorizontal2,
  ImagePlus,
  PenTool,
  Send,
  Smile,
  Sparkles,
  Square,
  Type,
  Video,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState, type PointerEvent} from 'react';
import {CAMERA_BACKDROPS} from '../data/featuredStories';
import {
  publishStory,
  sendAttachmentMessage,
  sendSnapMessage,
  uploadChatFile,
  uploadSnapMedia,
} from '../services/hamyService';
import type {ChatThread, PublicProfile, SnapFilterId} from '../types/hamy';
import {playMessageSentSound} from '../utils/soundEffects';
import {Avatar} from './Avatar';

interface CameraStudioProps {
  me: PublicProfile;
  chats: ChatThread[];
  profiles: PublicProfile[];
  initialTargetChatId?: string | null;
  onSentSnap: (chat: ChatThread) => void;
  onPublishedStory: () => void;
  onStartSelfChat: () => Promise<ChatThread>;
  onStartPeerChat: (peer: PublicProfile) => Promise<ChatThread>;
}

const FILTERS: {id: SnapFilterId; label: string; css: string}[] = [
  {id: 'normal', label: 'Normal', css: 'none'},
  {id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.35) contrast(1.05)'},
  {id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.22)'},
  {id: 'cinema', label: 'Cinema', css: 'contrast(1.18) saturate(0.88) brightness(0.95)'},
  {id: 'vivid', label: 'Vivid', css: 'saturate(1.55) contrast(1.08)'},
];

const BRUSH_COLORS = ['#FFFC00', '#F43F5E', '#38BDF8', '#FFFFFF', '#0F172A'];
const STICKERS = ['🔥', '✨', '💛', '🐯', '🌊', '🎉'];
const DURATIONS = [3, 5, 10, 0] as const;

export function CameraStudio({
  me,
  chats,
  profiles,
  initialTargetChatId,
  onSentSnap,
  onPublishedStory,
  onStartSelfChat,
  onStartPeerChat,
}: CameraStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<Blob[]>([]);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [captureMode, setCaptureMode] = useState<'photo' | 'video'>('photo');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordSec, setRecordSec] = useState(0);

  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedVideo, setCapturedVideo] = useState<{url: string; file: File} | null>(null);
  const [activeBackdropIdx, setActiveBackdropIdx] = useState(0);
  const [filterId, setFilterId] = useState<SnapFilterId>('normal');
  const [caption, setCaption] = useState('');
  const [showCaptionInput, setShowCaptionInput] = useState(false);
  const [drawEnabled, setDrawEnabled] = useState(false);
  const [showStickerBar, setShowStickerBar] = useState(false);
  const [placedSticker, setPlacedSticker] = useState<string | null>(null);
  const [brushColor, setBrushColor] = useState(BRUSH_COLORS[0]);
  const [durationSec, setDurationSec] = useState<number>(5);
  const [isDrawing, setIsDrawing] = useState(false);

  const [showSendSheet, setShowSendSheet] = useState(false);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialTargetChatId ?? null);
  const [sending, setSending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialTargetChatId) {
      setSelectedChatId(initialTargetChatId);
    }
  }, [initialTargetChatId]);

  const stopCameraStream = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      rec.stop();
    }
    mediaRecorderRef.current = null;
    setIsRecordingVideo(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const attachStreamToVideo = useCallback(async (stream: MediaStream) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.srcObject = stream;
    try {
      await videoEl.play();
    } catch {
      await new Promise<void>((resolve) => {
        const onReady = () => {
          videoEl.removeEventListener('loadedmetadata', onReady);
          void videoEl.play().catch(() => {});
          resolve();
        };
        videoEl.addEventListener('loadedmetadata', onReady);
        setTimeout(resolve, 600);
      });
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment' = facingMode, withAudio = false): Promise<boolean> => {
      setCameraError(null);
      setCameraLoading(true);
      stopCameraStream();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraLoading(false);
        setCameraError(
          'Camera is unavailable in this browser. You can upload a photo or video instead.',
        );
        return false;
      }

      const tryAcquire = async (constraints: MediaStreamConstraints) =>
        navigator.mediaDevices.getUserMedia(constraints);

      try {
        let stream: MediaStream;
        try {
          stream = await tryAcquire({
            video: {facingMode: {ideal: mode}, width: {ideal: 1080}, height: {ideal: 1440}},
            audio: withAudio,
          });
        } catch {
          try {
            stream = await tryAcquire({
              video: true,
              audio: withAudio,
            });
          } catch {
            stream = await tryAcquire({
              video: true,
              audio: false,
            });
          }
        }

        streamRef.current = stream;
        setCameraActive(true);
        await attachStreamToVideo(stream);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        setCameraError(
          msg.includes('notfound') || msg.includes('device')
            ? 'No camera found on this device. Use upload to pick a photo or video.'
            : 'Camera permission denied. Please allow camera access in your browser.',
        );
        return false;
      } finally {
        setCameraLoading(false);
      }
    },
    [attachStreamToVideo, facingMode, stopCameraStream],
  );

  useEffect(() => {
    void startCamera('user', false);
    return () => {
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (cameraActive && streamRef.current && videoRef.current && !capturedUrl && !capturedVideo) {
      if (videoRef.current.srcObject !== streamRef.current) {
        void attachStreamToVideo(streamRef.current);
      }
    }
  }, [attachStreamToVideo, cameraActive, capturedUrl, capturedVideo]);

  useEffect(() => {
    if (!isRecordingVideo) return;
    const id = setInterval(() => {
      setRecordSec((s) => {
        if (s >= 29) {
          stopVideoRecording();
          return 30;
        }
        return s + 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [isRecordingVideo]);

  const stopVideoRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const startVideoRecording = async () => {
    setCameraError(null);
    const hasAudio =
      streamRef.current && streamRef.current.getAudioTracks().length > 0 && cameraActive;
    if (!cameraActive || !hasAudio) {
      const ok = await startCamera(facingMode, true);
      if (!ok || !streamRef.current) return;
    }

    const stream = streamRef.current;
    if (!stream) return;

    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const mimeType =
      typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
        : '';

    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, {mimeType})
        : new MediaRecorder(stream);

      videoChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          videoChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        setIsRecordingVideo(false);
        const cleanMime = (recorder.mimeType || 'video/webm').split(';')[0].trim().toLowerCase();
        const finalMime = cleanMime.startsWith('video/') ? cleanMime : 'video/webm';
        const ext = finalMime === 'video/mp4' ? 'mp4' : 'webm';
        const blob = new Blob(videoChunksRef.current, {type: finalMime});
        if (blob.size > 0) {
          const file = new File([blob], `hamy_video_${Date.now()}.${ext}`, {type: finalMime});
          const url = URL.createObjectURL(file);
          setCapturedVideo({url, file});
          stopCameraStream();
        } else {
          setCameraError('No video captured. Please try again.');
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordSec(0);
      setIsRecordingVideo(true);
      recorder.start(250);
    } catch {
      setCameraError('Video recording is not supported in this browser.');
    }
  };

  const handleCapturePhoto = () => {
    if (cameraActive && videoRef.current && videoRef.current.videoWidth > 0) {
      const video = videoRef.current;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const targetRatio = canvas.width / canvas.height;
        const videoRatio = vw / vh;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        if (videoRatio > targetRatio) {
          sw = vh * targetRatio;
          sx = (vw - sw) / 2;
        } else {
          sh = vw / targetRatio;
          sy = (vh - sh) / 2;
        }
        if (facingMode === 'user') {
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        setCapturedUrl(canvas.toDataURL('image/jpeg', 0.88));
        stopCameraStream();
      }
      return;
    }

    const backdrop = CAMERA_BACKDROPS[activeBackdropIdx];
    setCapturedUrl(backdrop.url);
    stopCameraStream();
  };

  const handleShutterClick = () => {
    if (captureMode === 'video') {
      if (isRecordingVideo) {
        stopVideoRecording();
      } else {
        void startVideoRecording();
      }
      return;
    }
    handleCapturePhoto();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.type.startsWith('video/')) {
      if (file.size > 18_000_000) {
        setCameraError('Video exceeds the 18MB size limit.');
        return;
      }
      setCapturedVideo((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return {url: URL.createObjectURL(file), file};
      });
      setCapturedUrl(null);
      stopCameraStream();
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCapturedUrl(reader.result);
        setCapturedVideo(null);
        stopCameraStream();
      }
    };
    reader.readAsDataURL(file);
  };

  const clearDoodles = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const resetEditor = () => {
    setCapturedUrl(null);
    setCapturedVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setCaption('');
    setShowCaptionInput(false);
    setDrawEnabled(false);
    setShowStickerBar(false);
    setPlacedSticker(null);
    setShowSendSheet(false);
    setStatusMessage(null);
    setFilterId('normal');
    clearDoodles();
    void startCamera(facingMode, false);
  };

  const getCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return {x: 0, y: 0};
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawEnabled || !drawCanvasRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = brushColor;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setIsDrawing(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !drawEnabled || !drawCanvasRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const composeFinalDataUrl = async (): Promise<string> => {
    if (!capturedUrl) throw new Error('No photo selected.');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not load photo.'));
      img.src = capturedUrl;
    });

    const outCanvas = document.createElement('canvas');
    outCanvas.width = 540;
    outCanvas.height = 810;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    const selectedFilter = FILTERS.find((f) => f.id === filterId)?.css ?? 'none';
    ctx.filter = selectedFilter;

    const iw = img.naturalWidth || 540;
    const ih = img.naturalHeight || 810;
    const targetRatio = outCanvas.width / outCanvas.height;
    const imgRatio = iw / ih;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imgRatio > targetRatio) {
      sw = ih * targetRatio;
      sx = (iw - sw) / 2;
    } else {
      sh = iw / targetRatio;
      sy = (ih - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);
    ctx.filter = 'none';

    if (drawCanvasRef.current) {
      ctx.drawImage(drawCanvasRef.current, 0, 0, outCanvas.width, outCanvas.height);
    }

    if (placedSticker) {
      ctx.font = '76px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(placedSticker, outCanvas.width * 0.82, outCanvas.height * 0.24);
    }

    return outCanvas.toDataURL('image/jpeg', 0.84);
  };

  const handleSendToChat = async (targetChat: ChatThread) => {
    if (sending) return;
    setSending(true);
    setStatusMessage(null);
    try {
      if (capturedVideo) {
        const uploaded = await uploadChatFile(capturedVideo.file);
        await sendAttachmentMessage(targetChat, me, {
          kind: 'video',
          mediaUrl: uploaded.mediaUrl,
          caption,
          fileName: uploaded.fileName,
          fileSize: uploaded.fileSize,
          isOneView: durationSec > 0,
        });
      } else {
        const dataUrl = await composeFinalDataUrl();
        const mediaUrl = await uploadSnapMedia(dataUrl);
        await sendSnapMessage(targetChat, me, {
          mediaUrl,
          caption,
          durationSec,
        });
      }
      playMessageSentSound();
      resetEditor();
      onSentSnap(targetChat);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not send Snap.');
    } finally {
      setSending(false);
    }
  };

  const handlePublishStory = async () => {
    if (sending) return;
    setSending(true);
    setStatusMessage(null);
    try {
      if (capturedVideo) {
        const uploaded = await uploadChatFile(capturedVideo.file);
        await publishStory(me, {
          kind: 'video',
          mediaUrl: uploaded.mediaUrl,
          caption,
        });
      } else {
        const dataUrl = await composeFinalDataUrl();
        const mediaUrl = await uploadSnapMedia(dataUrl);
        await publishStory(me, {
          kind: 'image',
          mediaUrl,
          caption,
        });
      }
      resetEditor();
      onPublishedStory();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not publish Story.');
    } finally {
      setSending(false);
    }
  };

  const activeFilterCss = FILTERS.find((f) => f.id === filterId)?.css ?? 'none';
  const currentBackdrop = CAMERA_BACKDROPS[activeBackdropIdx];
  const otherProfiles = profiles.filter((p) => p.uid !== me.uid);
  const inEditor = Boolean(capturedUrl || capturedVideo);

  const getPeerLabel = (chat: ChatThread) => {
    if (chat.userA === chat.userB) return `${me.displayName} (You)`;
    const peerUid = chat.userA === me.uid ? chat.userB : chat.userA;
    const livePeer = profiles.find((p) => p.uid === peerUid);
    return livePeer?.displayName || (chat.userA === me.uid ? chat.userBName : chat.userAName);
  };

  const getPeerAvatar = (chat: ChatThread) => {
    if (chat.userA === chat.userB) return me.photoUrl;
    const peerUid = chat.userA === me.uid ? chat.userB : chat.userA;
    const livePeer = profiles.find((p) => p.uid === peerUid);
    return livePeer?.photoUrl ?? (chat.userA === me.uid ? chat.userBAvatar : chat.userAAvatar);
  };

  return (
    <div className="h-full flex flex-col bg-slate-950 text-white rounded-none lg:rounded-3xl overflow-hidden border-0 lg:border lg:border-white/10 relative select-none">
      {/* Main Viewfinder / Editor Canvas */}
      <div className="relative flex-1 min-h-[460px] flex items-center justify-center bg-slate-900 overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${
            facingMode === 'user' ? '-scale-x-100' : ''
          } ${cameraActive && !inEditor ? 'block' : 'hidden'}`}
          style={{filter: activeFilterCss}}
        />

        {!inEditor ? (
          <>
            {!cameraActive && (
              <img
                src={currentBackdrop.url}
                alt={currentBackdrop.label}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-90 transition-all duration-300"
                style={{filter: activeFilterCss}}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/75 pointer-events-none" />

            {/* Top Viewfinder Controls */}
            <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-3 z-10">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cameraLoading}
                  onClick={() =>
                    cameraActive
                      ? stopCameraStream()
                      : void startCamera(facingMode, captureMode === 'video')
                  }
                  className="px-3.5 py-2 rounded-xl bg-black/60 backdrop-blur-md text-xs font-semibold text-white hover:bg-black/80 transition flex items-center gap-2 min-h-[44px]"
                >
                  <Camera className="w-4 h-4 text-[#FFFC00]" />
                  <span>
                    {cameraLoading
                      ? 'Starting...'
                      : cameraActive
                        ? 'Stop Camera'
                        : 'Start Camera'}
                  </span>
                </button>
                {cameraActive && !isRecordingVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === 'user' ? 'environment' : 'user';
                      setFacingMode(next);
                      void startCamera(next, captureMode === 'video');
                    }}
                    aria-label="Flip camera"
                    className="w-11 h-11 rounded-xl bg-black/60 backdrop-blur-md flex items-center justify-center hover:bg-black/80 transition"
                  >
                    <FlipHorizontal2 className="w-5 h-5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-black/60 backdrop-blur-md text-xs font-semibold text-white hover:bg-black/80 transition flex items-center gap-2 min-h-[44px]"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Upload</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            {cameraError && (
              <div className="absolute top-18 left-4 right-4 bg-black/80 backdrop-blur-md border border-white/10 rounded-xl px-4 py-2.5 text-xs text-amber-200 z-10 flex items-center justify-between gap-2">
                <span>{cameraError}</span>
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode, false)}
                  className="font-bold text-[#FFFC00] shrink-0 hover:underline"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Bottom Camera Controls */}
            <div className="absolute bottom-5 left-4 right-4 flex flex-col items-center gap-3.5 z-10">
              {!cameraActive && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full px-1">
                  {CAMERA_BACKDROPS.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveBackdropIdx(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[36px] transition ${
                        idx === activeBackdropIdx
                          ? 'bg-[#FFFC00] text-slate-950 font-bold'
                          : 'bg-black/55 text-white/85 hover:bg-black/75'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Filter Selector */}
              {captureMode === 'photo' && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
                  {FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterId(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 transition ${
                        filterId === f.id
                          ? 'bg-white text-slate-950 font-semibold'
                          : 'bg-black/45 text-white/80 hover:bg-black/65'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Photo / Video Mode Switch */}
              <div className="flex items-center gap-2 bg-black/60 backdrop-blur-md p-1 rounded-xl">
                <button
                  type="button"
                  disabled={isRecordingVideo}
                  onClick={() => setCaptureMode('photo')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition min-h-[36px] ${
                    captureMode === 'photo'
                      ? 'bg-[#FFFC00] text-slate-950'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  disabled={isRecordingVideo}
                  onClick={() => setCaptureMode('video')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition min-h-[36px] ${
                    captureMode === 'video'
                      ? 'bg-[#FFFC00] text-slate-950'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Video</span>
                </button>
              </div>

              {isRecordingVideo && (
                <p className="font-mono-num text-xs font-bold text-rose-400 bg-black/70 px-3 py-1 rounded-lg">
                  Recording · 00:{String(recordSec).padStart(2, '0')} / 00:30
                </p>
              )}

              {/* Shutter / Video Record Ring */}
              <button
                type="button"
                onClick={handleShutterClick}
                aria-label={
                  captureMode === 'video'
                    ? isRecordingVideo
                      ? 'Stop recording'
                      : 'Start video recording'
                    : 'Take Photo'
                }
                className={`w-[74px] h-[74px] rounded-full border-[5px] ${
                  isRecordingVideo ? 'border-rose-500 bg-rose-500/20' : 'border-[#FFFC00] bg-white/15'
                } hover:brightness-105 active:scale-95 transition flex items-center justify-center shadow-lg`}
              >
                {captureMode === 'video' ? (
                  isRecordingVideo ? (
                    <Square className="w-6 h-6 text-rose-500 fill-rose-500" />
                  ) : (
                    <span className="w-[54px] h-[54px] rounded-full bg-rose-500" />
                  )
                ) : (
                  <span className="w-[54px] h-[54px] rounded-full bg-white/95" />
                )}
              </button>
            </div>
          </>
        ) : (
          /* Editor Mode */
          <>
            {capturedVideo ? (
              <video
                src={capturedVideo.url}
                controls
                autoPlay
                loop
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <>
                <img
                  src={capturedUrl!}
                  alt="Captured Snap"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  style={{filter: activeFilterCss}}
                />
                <canvas
                  ref={drawCanvasRef}
                  width={540}
                  height={810}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className={`absolute inset-0 w-full h-full ${
                    drawEnabled ? 'cursor-crosshair touch-none' : 'pointer-events-none'
                  }`}
                />
              </>
            )}

            {/* Centered Caption Strip */}
            {(showCaptionInput || caption) && (
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 z-20 px-0">
                <input
                  type="text"
                  maxLength={140}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Add a caption..."
                  autoFocus={showCaptionInput}
                  className="w-full bg-black/65 backdrop-blur-sm text-white text-center text-base font-medium py-2.5 px-4 outline-none placeholder:text-white/60"
                />
              </div>
            )}

            {placedSticker && !capturedVideo && (
              <div className="absolute top-[18%] right-[10%] text-6xl pointer-events-none drop-shadow-lg z-10">
                {placedSticker}
              </div>
            )}

            {/* Editor Top Action Rail */}
            <div className="absolute top-4 left-4 right-4 flex items-start justify-between z-20">
              <button
                type="button"
                onClick={resetEditor}
                aria-label="Discard"
                className="w-11 h-11 rounded-xl bg-black/60 backdrop-blur-md flex items-center justify-center hover:bg-black/80 transition"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col items-end gap-2">
                <div className="flex items-center gap-2">
                  {!capturedVideo && (
                    <button
                      type="button"
                      onClick={() => setShowStickerBar((prev) => !prev)}
                      aria-label="Add sticker"
                      className={`w-11 h-11 rounded-xl backdrop-blur-md flex items-center justify-center transition ${
                        showStickerBar ? 'bg-[#FFFC00] text-slate-950' : 'bg-black/60 text-white'
                      }`}
                    >
                      <Smile className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCaptionInput((prev) => !prev)}
                    aria-label="Add text"
                    className={`w-11 h-11 rounded-xl backdrop-blur-md flex items-center justify-center transition ${
                      showCaptionInput ? 'bg-[#FFFC00] text-slate-950' : 'bg-black/60 text-white'
                    }`}
                  >
                    <Type className="w-5 h-5" />
                  </button>
                  {!capturedVideo && (
                    <button
                      type="button"
                      onClick={() => setDrawEnabled((prev) => !prev)}
                      aria-label="Draw"
                      className={`w-11 h-11 rounded-xl backdrop-blur-md flex items-center justify-center transition ${
                        drawEnabled ? 'bg-[#FFFC00] text-slate-950' : 'bg-black/60 text-white'
                      }`}
                    >
                      <PenTool className="w-5 h-5" />
                    </button>
                  )}
                  {drawEnabled && !capturedVideo && (
                    <button
                      type="button"
                      onClick={clearDoodles}
                      aria-label="Clear drawing"
                      className="w-11 h-11 rounded-xl bg-black/60 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/80"
                    >
                      <Eraser className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {showStickerBar && !capturedVideo && (
                  <div className="flex items-center gap-1.5 bg-black/70 backdrop-blur-md p-1.5 rounded-xl">
                    {STICKERS.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setPlacedSticker((prev) => (prev === st ? null : st))
                        }
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-lg transition ${
                          placedSticker === st ? 'bg-[#FFFC00]' : 'hover:bg-white/15'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}

                {drawEnabled && !capturedVideo && (
                  <div className="flex items-center gap-1.5 bg-black/65 backdrop-blur-md p-1.5 rounded-xl">
                    {BRUSH_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setBrushColor(color)}
                        aria-label={`Color ${color}`}
                        style={{backgroundColor: color}}
                        className={`w-7 h-7 rounded-full border-2 transition ${
                          brushColor === color
                            ? 'border-white scale-110'
                            : 'border-transparent opacity-80'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {statusMessage && (
              <div className="absolute top-18 left-4 right-4 bg-rose-950/90 border border-rose-700 rounded-xl px-4 py-2 text-xs text-rose-200 z-20">
                {statusMessage}
              </div>
            )}

            {/* Editor Bottom Bar */}
            <div className="absolute bottom-4 left-4 right-4 space-y-3 z-20">
              {!capturedVideo && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterId(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 transition ${
                        filterId === f.id
                          ? 'bg-white text-slate-950 font-semibold'
                          : 'bg-black/55 text-white/80 hover:bg-black/75'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1 bg-black/65 backdrop-blur-md p-1 rounded-xl">
                  <Clock className="w-4 h-4 text-white/75 ml-2 mr-1" />
                  {DURATIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setDurationSec(sec)}
                      className={`px-2.5 py-1.5 rounded-lg font-mono-num text-xs font-semibold min-h-[36px] transition ${
                        durationSec === sec
                          ? 'bg-[#FFFC00] text-slate-950'
                          : 'text-white/85 hover:bg-white/10'
                      }`}
                    >
                      {sec === 0 ? '∞' : `${sec}s`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void handlePublishStory()}
                    className="px-3.5 py-2.5 rounded-xl bg-black/70 backdrop-blur-md text-white text-xs font-semibold hover:bg-black/85 transition flex items-center gap-1.5 min-h-[44px] whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4 text-[#FFFC00]" />
                    <span>{sending ? 'Publishing...' : 'Public Story'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setShowSendSheet(true)}
                    className="px-4 py-2.5 rounded-xl bg-[#FFFC00] text-slate-950 text-sm font-bold hover:brightness-95 transition flex items-center gap-2 min-h-[44px] whitespace-nowrap"
                  >
                    <span>Send</span>
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Send-To Sheet */}
      {showSendSheet && (
        <div className="absolute inset-0 z-30 bg-black/75 backdrop-blur-sm flex items-end lg:items-center justify-center p-0 lg:p-6">
          <div className="w-full lg:max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl lg:rounded-3xl border border-slate-200 dark:border-slate-800 max-h-[80%] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Send to Friend or Stories</h3>
              <button
                type="button"
                onClick={() => setShowSendSheet(false)}
                aria-label="Close"
                className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {statusMessage && (
              <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 text-xs">
                {statusMessage}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void handlePublishStory()}
                className="w-full p-3 rounded-2xl bg-[#FFFC00]/25 hover:bg-[#FFFC00]/35 border border-[#FFFC00]/50 flex items-center justify-between transition min-h-[56px]"
              >
                <div className="flex items-center gap-3">
                  <Avatar src={me.photoUrl} name={me.displayName} size="sm" hasStoryRing />
                  <div className="text-left">
                    <p className="text-sm font-bold">Your Story (Public)</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Visible to everyone on Hamy
                    </p>
                  </div>
                </div>
                <Send className="w-4 h-4" />
              </button>

              {chats.length > 0 && (
                <p className="text-xs font-semibold text-slate-500 px-1 pt-2">
                  Recent Chats
                </p>
              )}
              {chats.map((chat) => {
                const isSelected = selectedChatId === chat.chatId;
                return (
                  <button
                    key={chat.chatId}
                    type="button"
                    disabled={sending}
                    onClick={() => void handleSendToChat(chat)}
                    className={`w-full p-3 rounded-2xl border flex items-center justify-between transition min-h-[56px] ${
                      isSelected
                        ? 'border-slate-900 dark:border-[#FFFC00] bg-slate-50 dark:bg-slate-800/80'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={getPeerAvatar(chat)} name={getPeerLabel(chat)} size="sm" />
                      <div className="text-left truncate">
                        <p className="text-sm font-semibold truncate">{getPeerLabel(chat)}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {capturedVideo
                            ? durationSec === 0
                              ? 'Saved video'
                              : '1x view-once video'
                            : durationSec === 0
                              ? 'Saved photo'
                              : `Snap · ${durationSec}s`}
                        </p>
                      </div>
                    </div>
                    {sending ? (
                      <span className="text-xs text-slate-500">Sending...</span>
                    ) : (
                      <Check className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                );
              })}

              <p className="text-xs font-semibold text-slate-500 px-1 pt-2">
                People on Hamy
              </p>
              <button
                type="button"
                disabled={sending}
                onClick={async () => {
                  const selfChat = await onStartSelfChat();
                  await handleSendToChat(selfChat);
                }}
                className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-between min-h-[56px]"
              >
                <div className="flex items-center gap-3">
                  <Avatar src={me.photoUrl} name={me.displayName} size="sm" />
                  <div className="text-left">
                    <p className="text-sm font-semibold">My Notes (Send to yourself)</p>
                    <p className="text-xs text-slate-500">Quick test</p>
                  </div>
                </div>
                <Send className="w-4 h-4 text-slate-400" />
              </button>

              {otherProfiles.map((peer) => (
                <button
                  key={peer.uid}
                  type="button"
                  disabled={sending}
                  onClick={async () => {
                    const chat = await onStartPeerChat(peer);
                    await handleSendToChat(chat);
                  }}
                  className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-between min-h-[56px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={peer.photoUrl} name={peer.displayName} size="sm" />
                    <div className="text-left truncate">
                      <p className="text-sm font-semibold truncate">{peer.displayName}</p>
                      <p className="text-xs text-slate-500 truncate">@{peer.username}</p>
                    </div>
                  </div>
                  <Send className="w-4 h-4 text-slate-400" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
