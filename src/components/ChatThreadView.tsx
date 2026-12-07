import {
  ArrowLeft,
  Bookmark,
  Camera,
  Download,
  EyeOff,
  FileAudio,
  FileText,
  Flame,
  Image as ImageIcon,
  Lock,
  Mic,
  Paperclip,
  Phone,
  Reply,
  Send,
  SmilePlus,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {
  addMessageReaction,
  clearChatUnread,
  markSnapOpened,
  sendAttachmentMessage,
  sendTextMessage,
  sendVoiceMessage,
  subscribeChatMessages,
  toggleMessageSaved,
  uploadChatFile,
  uploadSnapMedia,
} from '../services/hamyService';
import {
  HAMY_LIMITS,
  type ChatMessage,
  type ChatThread,
  type PublicProfile,
  type ReactionKey,
} from '../types/hamy';
import {playMessageSentSound} from '../utils/soundEffects';
import {Avatar} from './Avatar';
import {SnapViewerModal, type ViewerSlide} from './SnapViewerModal';
import {VoiceMessagePlayer} from './VoiceMessagePlayer';

interface ChatThreadViewProps {
  me: PublicProfile;
  chat: ChatThread;
  peerNameOverride?: string;
  peerAvatarOverride?: string;
  isPeerOnline?: boolean;
  isPeerTyping?: boolean;
  onTypingChange?: (peerUid: string, chatId: string, isTyping: boolean) => void;
  onStartVoiceCall?: (
    peerUid: string,
    peerName: string,
    peerAvatar: string,
    chatId: string,
    mode?: 'audio' | 'video',
  ) => void;
  onBack?: () => void;
  onOpenCameraForChat: (chatId: string) => void;
}

interface PendingAttachment {
  kind: 'snap' | 'video';
  file: File;
  previewUrl: string;
}

const REACTION_OPTIONS: {key: ReactionKey; emoji: string}[] = [
  {key: 'heart', emoji: '❤️'},
  {key: 'laugh', emoji: '😂'},
  {key: 'fire', emoji: '🔥'},
  {key: 'wow', emoji: '😮'},
  {key: 'clap', emoji: '👏'},
];

function formatMessageTime(msg: ChatMessage): string {
  const ts = msg.createdAt;
  if (!ts || typeof ts.toDate !== 'function') return 'Now';
  return ts.toDate().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'File';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatThreadView({
  me,
  chat,
  peerNameOverride,
  peerAvatarOverride,
  isPeerOnline = false,
  isPeerTyping = false,
  onTypingChange,
  onStartVoiceCall,
  onBack,
  onOpenCameraForChat,
}: ChatThreadViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isOneViewText, setIsOneViewText] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeViewer, setActiveViewer] = useState<{
    msg: ChatMessage;
    isEphemeral: boolean;
  } | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [reactionMenuId, setReactionMenuId] = useState<string | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [attachmentCaption, setAttachmentCaption] = useState('');
  const [attachmentOneView, setAttachmentOneView] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(18);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordStartRef = useRef<number>(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const isSelf = chat.userA === chat.userB;
  const peerUid = isSelf ? me.uid : chat.userA === me.uid ? chat.userB : chat.userA;
  const peerName = isSelf
    ? `${me.displayName} (My Notes)`
    : peerNameOverride || (chat.userA === me.uid ? chat.userBName : chat.userAName);
  const peerAvatar = isSelf
    ? me.photoUrl
    : peerAvatarOverride ?? (chat.userA === me.uid ? chat.userBAvatar : chat.userAAvatar);

  useEffect(() => {
    const unsub = subscribeChatMessages(chat.chatId, (list) => {
      setMessages(list);
    });
    void clearChatUnread(chat, me.uid);
    return unsub;
  }, [chat, me.uid]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length, isPeerTyping]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      setRecordSec(Math.floor((Date.now() - recordStartRef.current) / 1000));
    }, 250);
    return () => clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (recordStreamRef.current) {
        recordStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const clearPendingAttachment = () => {
    setPendingAttachment((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setAttachmentCaption('');
    setAttachmentOneView(false);
  };

  const getReplyPreviewString = (msg: ChatMessage | null): string => {
    if (!msg) return '';
    if (msg.kind === 'text') {
      return msg.isOneView
        ? `${msg.senderName}: 1x secret message`.slice(0, 140)
        : `${msg.senderName}: ${msg.text}`.slice(0, 140);
    }
    if (msg.kind === 'voice') return `${msg.senderName}: Voice note (${msg.durationSec}s)`.slice(0, 140);
    if (msg.kind === 'video') return `${msg.senderName}: Video`.slice(0, 140);
    if (msg.kind === 'document') return `${msg.senderName}: ${msg.fileName || 'Document'}`.slice(0, 140);
    return `${msg.senderName}: Photo`.slice(0, 140);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!onTypingChange || isSelf) return;
    const hasContent = value.trim().length > 0;
    const now = Date.now();
    if (!hasContent) {
      lastTypingEmitRef.current = 0;
      onTypingChange(peerUid, chat.chatId, false);
    } else if (now - lastTypingEmitRef.current > 1200) {
      lastTypingEmitRef.current = now;
      onTypingChange(peerUid, chat.chatId, true);
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (hasContent) {
      typingTimerRef.current = setTimeout(() => {
        lastTypingEmitRef.current = 0;
        onTypingChange(peerUid, chat.chatId, false);
      }, 2000);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setStatusError(null);
    const textToSend = draft;
    const oneViewMode = isOneViewText;
    const replyText = getReplyPreviewString(replyingTo);
    setDraft('');
    setIsOneViewText(false);
    setReplyingTo(null);
    lastTypingEmitRef.current = 0;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (onTypingChange && !isSelf) {
      onTypingChange(peerUid, chat.chatId, false);
    }
    try {
      await sendTextMessage(chat, me, textToSend, replyText, oneViewMode);
      playMessageSentSound();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const stopRecordingTracks = () => {
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    setStatusError(null);
    setShowAttachMenu(false);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatusError('Voice recording is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      recordStreamRef.current = stream;

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const updateMeter = () => {
            if (!recordStreamRef.current) {
              void audioCtx.close().catch(() => {});
              return;
            }
            analyser.getByteFrequencyData(dataArray);
            const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
            setAudioLevel(Math.min(100, Math.max(15, Math.round((avg / 140) * 100))));
            requestAnimationFrame(updateMeter);
          };
          requestAnimationFrame(updateMeter);
        }
      } catch {
        // Visualizer is optional
      }

      const candidateTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const supportedType =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? candidateTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
          : '';
      const recorder = supportedType
        ? new MediaRecorder(stream, {mimeType: supportedType})
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSec(0);
      setIsRecording(true);
      recorder.start(250);
    } catch (err) {
      stopRecordingTracks();
      const detail = err instanceof Error ? err.message : '';
      setStatusError(
        detail.toLowerCase().includes('notfound') || detail.toLowerCase().includes('device')
          ? 'No microphone found on this device.'
          : 'Microphone permission was denied or blocked.',
      );
    }
  };

  const cancelVoiceRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      rec.stop();
    }
    stopRecordingTracks();
    setIsRecording(false);
    setRecordSec(0);
  };

  const finishAndSendVoice = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    const elapsed = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
    const replyText = getReplyPreviewString(replyingTo);
    setReplyingTo(null);
    setIsRecording(false);
    setSending(true);

    rec.onstop = async () => {
      stopRecordingTracks();
      try {
        const rawMime = (rec.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
        const normalizedMime =
          rawMime.startsWith('audio/') || rawMime === 'video/webm' ? rawMime : 'audio/webm';
        const blob = new Blob(audioChunksRef.current, {type: normalizedMime});
        if (blob.size === 0) {
          throw new Error('No audio recorded. Please speak before sending.');
        }

        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('Could not read audio recording.'));
          };
          reader.onerror = () => reject(new Error('Could not read audio recording.'));
          reader.readAsDataURL(blob);
        });
        const mediaUrl = await uploadSnapMedia(dataUrl);
        await sendVoiceMessage(chat, me, {
          mediaUrl,
          durationSec: elapsed,
          replyPreview: replyText,
        });
        playMessageSentSound();
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Could not send voice note.');
      } finally {
        setSending(false);
      }
    };

    try {
      rec.requestData();
    } catch {
      // Ignore if not supported
    }
    rec.stop();
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    setStatusError(null);
    setSending(true);
    try {
      const uploaded = await uploadChatFile(file);
      const replyText = getReplyPreviewString(replyingTo);
      setReplyingTo(null);
      await sendVoiceMessage(chat, me, {
        mediaUrl: uploaded.mediaUrl,
        durationSec: 5,
        replyPreview: replyText,
      });
      playMessageSentSound();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not send audio file.');
    } finally {
      setSending(false);
    }
  };

  const handleSelectImageOrVideo = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'snap' | 'video',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    setStatusError(null);
    if (file.size > 18_000_000) {
      setStatusError('File exceeds the 18MB size limit.');
      return;
    }
    clearPendingAttachment();
    const previewUrl = URL.createObjectURL(file);
    setPendingAttachment({kind, file, previewUrl});
  };

  const handleUploadDocumentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    setStatusError(null);
    setSending(true);
    try {
      const uploaded = await uploadChatFile(file);
      const replyText = getReplyPreviewString(replyingTo);
      setReplyingTo(null);
      await sendAttachmentMessage(chat, me, {
        kind: 'document',
        mediaUrl: uploaded.mediaUrl,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        replyPreview: replyText,
      });
      playMessageSentSound();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not send document.');
    } finally {
      setSending(false);
    }
  };

  const handleSendPendingAttachment = async () => {
    if (!pendingAttachment || sending) return;
    setSending(true);
    setStatusError(null);
    try {
      const uploaded = await uploadChatFile(pendingAttachment.file);
      const replyText = getReplyPreviewString(replyingTo);
      setReplyingTo(null);
      await sendAttachmentMessage(chat, me, {
        kind: pendingAttachment.kind,
        mediaUrl: uploaded.mediaUrl,
        caption: attachmentCaption,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        durationSec: pendingAttachment.kind === 'snap' && attachmentOneView ? 8 : 0,
        isOneView: attachmentOneView,
        replyPreview: replyText,
      });
      playMessageSentSound();
      clearPendingAttachment();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not send file.');
    } finally {
      setSending(false);
    }
  };

  const openEphemeralMessage = (msg: ChatMessage, isEphemeral = true) => {
    const isMine = msg.senderId === me.uid;
    if (isEphemeral) {
      if (msg.isOpened) return;
      if (!isSelf && isMine) return;
    }
    setActiveViewer({msg, isEphemeral});
  };

  const activeSlides: ViewerSlide[] = activeViewer
    ? [
        {
          id: activeViewer.msg.messageId,
          mediaUrl: activeViewer.msg.mediaUrl,
          caption: activeViewer.msg.caption,
          authorName: activeViewer.msg.senderName,
          authorAvatar: activeViewer.msg.senderId === me.uid ? me.photoUrl : peerAvatar,
          subtitle: `${formatMessageTime(activeViewer.msg)} · ${
            activeViewer.msg.kind === 'text'
              ? '1x Message'
              : activeViewer.msg.kind === 'video'
                ? activeViewer.isEphemeral
                  ? '1x Video'
                  : 'Video'
                : activeViewer.isEphemeral
                  ? '1x Photo'
                  : 'Photo'
          }`,
          durationSec:
            activeViewer.msg.kind === 'snap' && activeViewer.isEphemeral
              ? activeViewer.msg.durationSec || 8
              : 0,
          mediaKind:
            activeViewer.msg.kind === 'text'
              ? 'text'
              : activeViewer.msg.kind === 'video'
                ? 'video'
                : 'image',
          textBody: activeViewer.msg.text,
          isOneViewText: activeViewer.msg.kind === 'text',
        },
      ]
    : [];

  const renderMessageActions = (msg: ChatMessage, alignRight: boolean) => {
    const canSave = !msg.isOneView && msg.durationSec === 0;
    return (
      <div
        className={`flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition ${
          alignRight ? 'order-first' : ''
        }`}
      >
        <button
          type="button"
          onClick={() =>
            setReactionMenuId((prev) => (prev === msg.messageId ? null : msg.messageId))
          }
          aria-label="Add emoji reaction"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
        >
          <SmilePlus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setReplyingTo(msg)}
          aria-label="Reply"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
        >
          <Reply className="w-4 h-4" />
        </button>
        {canSave && (
          <button
            type="button"
            onClick={() => toggleMessageSaved(chat.chatId, msg)}
            aria-label={msg.isSaved ? 'Unsave' : 'Save'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
              msg.isSaved
                ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/50'
                : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${msg.isSaved ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="relative h-full flex flex-col bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-none lg:rounded-3xl border-0 lg:border lg:border-slate-200/80 dark:lg:border-white/10 overflow-hidden shadow-xs">
      {/* Hidden File Inputs */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => void handleUploadAudioFile(e)}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => handleSelectImageOrVideo(e, 'snap')}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/ogg"
        onChange={(e) => handleSelectImageOrVideo(e, 'video')}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
        onChange={(e) => void handleUploadDocumentFile(e)}
        className="hidden"
      />

      {/* Chat Header */}
      <div className="h-16 px-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="lg:hidden w-11 h-11 -ml-2 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="relative shrink-0">
            <Avatar src={peerAvatar} name={peerName} size="sm" />
            {isPeerOnline && !isSelf && (
              <span
                title="Online now"
                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
              />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-sm sm:text-base truncate">{peerName}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span className="font-mono-num">{chat.streakCount} Streak</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  isPeerTyping ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''
                }
              >
                {isPeerTyping
                  ? 'Typing...'
                  : isPeerOnline && !isSelf
                    ? 'Online now'
                    : 'Direct chat'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isSelf && onStartVoiceCall && (
            <>
              <button
                type="button"
                onClick={() => onStartVoiceCall(peerUid, peerName, peerAvatar, chat.chatId, 'audio')}
                aria-label="Start voice call"
                className="px-3 h-11 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs hover:bg-emerald-400 transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Phone className="w-4 h-4" />
                <span>Call</span>
              </button>
              <button
                type="button"
                onClick={() => onStartVoiceCall(peerUid, peerName, peerAvatar, chat.chatId, 'video')}
                aria-label="Start video call"
                title="Video call"
                className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-emerald-500 hover:text-white transition flex items-center justify-center shrink-0"
              >
                <Video className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onOpenCameraForChat(chat.chatId)}
            className="px-3.5 py-2 rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 transition flex items-center gap-1.5 min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">Send Snap</span>
          </button>
        </div>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-3 bg-[#F4F6FA] dark:bg-[#090B10]/70">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#FFFC00]/20 text-slate-900 dark:text-[#FFFC00] flex items-center justify-center">
              <Paperclip className="w-6 h-6" />
            </div>
            <p className="font-display font-bold text-base">Start the conversation</p>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs">
              Send text, voice notes, photos, videos, documents, or 1x view-once messages to {peerName}.
            </p>
            {!isSelf && onStartVoiceCall && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onStartVoiceCall(peerUid, peerName, peerAvatar, chat.chatId, 'audio')}
                  className="px-4 h-10 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs hover:bg-emerald-400 transition flex items-center gap-1.5"
                >
                  <Phone className="w-4 h-4" />
                  <span>Voice Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartVoiceCall(peerUid, peerName, peerAvatar, chat.chatId, 'video')}
                  className="px-4 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-[#FFFC00] transition flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" />
                  <span>Video Call</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === me.uid;
            const timeLabel = formatMessageTime(msg);
            const activeReactions = REACTION_OPTIONS.filter(
              (r) => (msg.reactions?.[r.key] ?? 0) > 0,
            );
            const isOneViewSnap =
              msg.kind === 'snap' && (Boolean(msg.isOneView) || msg.durationSec > 0);
            const isOneViewVideo = msg.kind === 'video' && Boolean(msg.isOneView);
            const isOneViewTextMsg = msg.kind === 'text' && Boolean(msg.isOneView);

            // One-View Cards (Picture, Video, or Text)
            if (isOneViewSnap || isOneViewVideo || isOneViewTextMsg) {
              const isOpened = msg.isOpened;
              const waitingPeer = !isSelf && isMine && !isOpened;
              const canOpen = !isOpened && (isSelf || !isMine);

              const kindTitle = isOneViewTextMsg
                ? '1x Message'
                : isOneViewVideo
                  ? '1x Video'
                  : '1x Photo';

              const cardLabel = isOpened
                ? `${kindTitle} · Opened`
                : waitingPeer
                  ? `${kindTitle} · Delivered`
                  : `${kindTitle} · Tap to view`;

              const accentBg = isOneViewVideo
                ? 'bg-violet-500 text-white'
                : isOneViewTextMsg
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-rose-500 text-white';

              const accentBorder = isOneViewVideo
                ? 'border-violet-200 dark:border-violet-900/70 hover:border-violet-400'
                : isOneViewTextMsg
                  ? 'border-amber-200 dark:border-amber-900/70 hover:border-amber-400'
                  : 'border-rose-200 dark:border-rose-900/70 hover:border-rose-400';

              return (
                <div
                  key={msg.messageId}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  {msg.replyPreview && (
                    <div className="max-w-[78%] mb-1 px-3 py-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      Reply: {msg.replyPreview}
                    </div>
                  )}
                  <div className="group flex items-center gap-1.5 max-w-[88%]">
                    {isMine && renderMessageActions(msg, true)}
                    <button
                      type="button"
                      disabled={!canOpen}
                      onClick={() => openEphemeralMessage(msg, true)}
                      className={`max-w-[300px] w-full text-left p-3.5 rounded-2xl border transition flex items-center justify-between gap-3 min-h-[56px] ${
                        canOpen
                          ? `bg-white dark:bg-slate-900 ${accentBorder} active:scale-[0.99]`
                          : 'bg-slate-100/80 dark:bg-slate-900/45 border-slate-200 dark:border-slate-800 opacity-75 cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            !isOpened
                              ? accentBg
                              : 'border-2 border-slate-300 dark:border-slate-700 text-slate-400'
                          }`}
                        >
                          {isOpened ? (
                            <Lock className="w-4 h-4" />
                          ) : isOneViewVideo ? (
                            <Video className="w-4 h-4" />
                          ) : isOneViewTextMsg ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {cardLabel}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                            {isMine ? 'You' : msg.senderName} · {timeLabel} · 1x
                          </p>
                        </div>
                      </div>
                    </button>
                    {!isMine && renderMessageActions(msg, false)}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={msg.messageId}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1 px-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {isMine ? 'You' : msg.senderName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{timeLabel}</span>
                  {msg.isSaved && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-600 dark:text-amber-400 font-medium">
                        Saved
                      </span>
                    </>
                  )}
                </div>

                {msg.replyPreview && (
                  <div className="max-w-[78%] mb-1 px-3 py-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    Reply: {msg.replyPreview}
                  </div>
                )}

                <div className="group relative flex items-end gap-1.5 max-w-[88%]">
                  {isMine && renderMessageActions(msg, true)}

                  {msg.kind === 'voice' ? (
                    <VoiceMessagePlayer
                      messageId={msg.messageId}
                      mediaUrl={msg.mediaUrl}
                      durationSec={msg.durationSec}
                      isMine={isMine}
                    />
                  ) : msg.kind === 'snap' ? (
                    <button
                      type="button"
                      onClick={() => openEphemeralMessage(msg, false)}
                      className="max-w-[270px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-left hover:opacity-95 transition"
                    >
                      <img
                        src={msg.mediaUrl}
                        alt={msg.caption || 'Photo'}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[280px] object-cover bg-slate-200 dark:bg-slate-800"
                      />
                      {msg.caption && (
                        <p className="px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
                          {msg.caption}
                        </p>
                      )}
                    </button>
                  ) : msg.kind === 'video' ? (
                    <div className="max-w-[290px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <video
                        src={msg.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[300px] bg-black"
                      />
                      {msg.caption && (
                        <p className="px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
                          {msg.caption}
                        </p>
                      )}
                    </div>
                  ) : msg.kind === 'document' ? (
                    <div
                      className={`max-w-[300px] px-3.5 py-3 rounded-2xl border flex items-center gap-3 ${
                        isMine
                          ? 'bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 border-transparent'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isMine
                            ? 'bg-white/15 dark:bg-slate-950/15'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">
                          {msg.fileName || 'Document'}
                        </p>
                        <p
                          className={`text-[11px] font-mono-num ${
                            isMine
                              ? 'text-white/75 dark:text-slate-800'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatFileSize(msg.fileSize)}
                        </p>
                      </div>
                      <a
                        href={msg.mediaUrl}
                        download={msg.fileName || true}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Download ${msg.fileName || 'document'}`}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition ${
                          isMine
                            ? 'bg-white/15 hover:bg-white/25 dark:bg-slate-950/15 dark:hover:bg-slate-950/25'
                            : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    </div>
                  ) : (
                    <div
                      className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                        isMine
                          ? 'bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 font-medium'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {msg.text}
                    </div>
                  )}

                  {!isMine && renderMessageActions(msg, false)}
                </div>

                {/* Reaction Picker */}
                {reactionMenuId === msg.messageId && (
                  <div className="mt-1.5 flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-1 shadow-md">
                    {REACTION_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setReactionMenuId(null);
                          void addMessageReaction(chat.chatId, msg, opt.key);
                        }}
                        className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-base transition"
                      >
                        {opt.emoji}
                      </button>
                    ))}
                  </div>
                )}

                {/* Reaction Summary */}
                {activeReactions.length > 0 && (
                  <div className="mt-1 px-1 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 font-mono-num">
                    {activeReactions.map((r) => (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => void addMessageReaction(chat.chatId, msg, r.key)}
                        className="hover:scale-110 transition"
                      >
                        {r.emoji} {msg.reactions?.[r.key]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        {isPeerTyping && !isSelf && (
          <div className="flex items-end gap-2 pt-1">
            <Avatar src={peerAvatar} name={peerName} size="sm" />
            <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 shadow-xs flex items-center gap-2">
              <div className="flex items-center gap-1">
                <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-emerald-500" />
              </div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {peerName.split(' ')[0]} is typing...
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Attachment Popover */}
      {showAttachMenu && !isRecording && (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs font-semibold hover:border-[#FFFC00] transition"
          >
            <ImageIcon className="w-4 h-4 text-rose-500 shrink-0" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs font-semibold hover:border-[#FFFC00] transition"
          >
            <Video className="w-4 h-4 text-violet-500 shrink-0" />
            <span>Video</span>
          </button>
          <button
            type="button"
            onClick={() => docInputRef.current?.click()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs font-semibold hover:border-[#FFFC00] transition"
          >
            <FileText className="w-4 h-4 text-sky-500 shrink-0" />
            <span>Document</span>
          </button>
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs font-semibold hover:border-[#FFFC00] transition"
          >
            <FileAudio className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Audio File</span>
          </button>
        </div>
      )}

      {/* Reply Banner, One-View Indicator, or Error */}
      {(replyingTo || statusError || isOneViewText) && (
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-between gap-3 text-xs shrink-0">
          <span
            className={
              statusError
                ? 'text-rose-600 dark:text-rose-400'
                : isOneViewText
                  ? 'text-amber-700 dark:text-[#FFFC00] font-semibold'
                  : 'text-slate-600 dark:text-slate-300 truncate'
            }
          >
            {statusError
              ? statusError
              : isOneViewText
                ? 'One-View Mode (1x): This message can only be read once.'
                : `Replying to: ${getReplyPreviewString(replyingTo)}`}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {statusError && (
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="font-bold text-slate-900 dark:text-[#FFFC00] hover:underline"
              >
                Upload audio file
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setReplyingTo(null);
                setStatusError(null);
                setIsOneViewText(false);
              }}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Bottom Composer */}
      {isRecording ? (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={cancelVoiceRecording}
            aria-label="Discard recording"
            className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 text-rose-600 flex items-center justify-center border border-rose-200 dark:border-rose-900 shrink-0"
          >
            <Trash2 className="w-5 h-5" />
          </button>

          <div className="flex-1 flex items-center gap-3 px-2 min-w-0">
            <span className="font-mono-num text-sm font-bold text-rose-600 dark:text-rose-400 shrink-0">
              {formatClock(recordSec)}
            </span>
            <div className="flex-1 h-2 rounded-full bg-rose-200 dark:bg-rose-900/60 overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-all duration-75"
                style={{width: `${audioLevel}%`}}
              />
            </div>
            <span className="text-xs text-rose-700 dark:text-rose-300 hidden sm:inline">
              Recording...
            </span>
          </div>

          <button
            type="button"
            onClick={finishAndSendVoice}
            aria-label="Send voice note"
            className="px-4 h-11 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0"
          >
            <span>Send Voice</span>
            <Send className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSend}
          className="p-3 border-t border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
        >
          <button
            type="button"
            onClick={() => onOpenCameraForChat(chat.chatId)}
            aria-label="Take Snap"
            className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center hover:bg-[#FFFC00] hover:text-slate-950 transition shrink-0"
          >
            <Camera className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={sending}
            onClick={() => setShowAttachMenu((v) => !v)}
            aria-label="Attach photo, video, or document"
            className={`w-11 h-11 rounded-xl flex items-center justify-center transition shrink-0 ${
              showAttachMenu
                ? 'bg-[#FFFC00] text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Paperclip className="w-5 h-5" />
          </button>

          <div className="flex-1 flex items-center gap-1.5 h-11 pl-3.5 pr-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 focus-within:ring-2 focus-within:ring-[#FFFC00] min-w-0">
            <input
              type="text"
              maxLength={HAMY_LIMITS.TEXT_MAX}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder={
                isOneViewText ? 'Type a 1x secret message...' : 'Type a message...'
              }
              className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 outline-none min-w-0"
            />
            <button
              type="button"
              onClick={() => setIsOneViewText((v) => !v)}
              title="Send as 1x View-Once Message"
              aria-label="Toggle 1x view-once message"
              className={`h-8 px-2.5 rounded-lg text-xs font-mono-num font-bold flex items-center gap-1 transition shrink-0 ${
                isOneViewText
                  ? 'bg-[#FFFC00] text-slate-950'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>1x</span>
            </button>
          </div>

          {draft.trim().length > 0 ? (
            <button
              type="submit"
              disabled={sending}
              aria-label="Send message"
              className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 flex items-center justify-center disabled:opacity-40 hover:opacity-90 transition shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={sending}
              onClick={() => void startVoiceRecording()}
              aria-label="Record voice note"
              className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 flex items-center justify-center hover:opacity-90 transition shrink-0"
            >
              <Mic className="w-5 h-5" />
            </button>
          )}
        </form>
      )}

      {/* Pending Photo / Video Send Modal */}
      {pendingAttachment && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                {pendingAttachment.kind === 'video' ? 'Send Video' : 'Send Photo'}
              </h3>
              <button
                type="button"
                onClick={clearPendingAttachment}
                aria-label="Close"
                className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-2xl overflow-hidden bg-black flex items-center justify-center max-h-64">
                {pendingAttachment.kind === 'video' ? (
                  <video
                    src={pendingAttachment.previewUrl}
                    controls
                    playsInline
                    className="w-full max-h-64 object-contain"
                  />
                ) : (
                  <img
                    src={pendingAttachment.previewUrl}
                    alt={pendingAttachment.file.name}
                    className="w-full max-h-64 object-contain"
                  />
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate max-w-[70%]">{pendingAttachment.file.name}</span>
                <span className="font-mono-num">
                  {formatFileSize(pendingAttachment.file.size)}
                </span>
              </div>

              {/* One-View vs Permanent Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAttachmentOneView(false)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition ${
                    !attachmentOneView
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-transparent'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Keep in Chat
                </button>
                <button
                  type="button"
                  onClick={() => setAttachmentOneView(true)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    attachmentOneView
                      ? 'bg-[#FFFC00] text-slate-950 border-transparent'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>View Once (1x)</span>
                </button>
              </div>

              <input
                type="text"
                maxLength={HAMY_LIMITS.CAPTION_MAX}
                value={attachmentCaption}
                onChange={(e) => setAttachmentCaption(e.target.value)}
                placeholder="Add an optional caption..."
                className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
              />

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearPendingAttachment}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSendPendingAttachment()}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Sending...' : 'Send Now'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeViewer && (
        <SnapViewerModal
          slides={activeSlides}
          onSlideShown={() => {
            if (activeViewer.isEphemeral && !activeViewer.msg.isOpened) {
              void markSnapOpened(chat, activeViewer.msg, me.uid);
            }
          }}
          onClose={() => setActiveViewer(null)}
        />
      )}
    </div>
  );
}
