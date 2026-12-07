import {useCallback, useEffect, useRef, useState} from 'react';
import type {PublicProfile} from '../types/hamy';
import {playRingTonePulse, unlockAudioPlayback} from '../utils/soundEffects';

export type CallState = 'idle' | 'calling' | 'incoming' | 'connected';
export type CallMode = 'audio' | 'video';

export interface ActiveCallSession {
  chatId: string;
  peerUid: string;
  peerName: string;
  peerAvatar: string;
  mode: CallMode;
  pendingOffer?: RTCSessionDescriptionInit;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
    {urls: 'stun:stun2.l.google.com:19302'},
  ],
};

export function useVoiceChat(me: PublicProfile | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const typingTimeoutsRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const disconnectGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [typingByChatId, setTypingByChatId] = useState<Record<string, boolean>>({});
  const [callState, setCallState] = useState<CallState>('idle');
  const [callSession, setCallSession] = useState<ActiveCallSession | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [callElapsedSec, setCallElapsedSec] = useState(0);
  const [callNotice, setCallNotice] = useState<string | null>(null);

  const callStateRef = useRef<CallState>('idle');
  const callSessionRef = useRef<ActiveCallSession | null>(null);
  callStateRef.current = callState;
  callSessionRef.current = callSession;

  const attachStreamsToElements = useCallback(() => {
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.muted = false;
      void remoteAudioRef.current.play().catch(() => {});
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      void remoteVideoRef.current.play().catch(() => {});
    }
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      void localVideoRef.current.play().catch(() => {});
    }
  }, []);

  const cleanupCallResources = useCallback(() => {
    if (disconnectGraceTimerRef.current) {
      clearTimeout(disconnectGraceTimerRef.current);
      disconnectGraceTimerRef.current = null;
    }
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    pendingIceRef.current = [];
    setIsMuted(false);
    setIsCameraOff(false);
    setCallElapsedSec(0);
    setCallState('idle');
    setCallSession(null);
  }, []);

  const sendWs = useCallback((payload: unknown): boolean => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const ensureWsOpen = useCallback(async (): Promise<boolean> => {
    const ws = wsRef.current;
    if (!ws) return false;
    if (ws.readyState === WebSocket.OPEN) return true;
    if (ws.readyState !== WebSocket.CONNECTING) return false;

    return await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(ws.readyState === WebSocket.OPEN), 1800);
      const handleOpen = () => {
        clearTimeout(timeout);
        ws.removeEventListener('open', handleOpen);
        resolve(true);
      };
      ws.addEventListener('open', handleOpen);
    });
  }, []);

  const createPeerConnection = useCallback(
    (peerUid: string, chatId: string) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'call:ice',
            toUid: peerUid,
            chatId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          remoteStreamRef.current = stream;
        } else {
          if (!remoteStreamRef.current) {
            remoteStreamRef.current = new MediaStream();
          }
          remoteStreamRef.current.addTrack(event.track);
        }
        attachStreamsToElements();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          if (disconnectGraceTimerRef.current) {
            clearTimeout(disconnectGraceTimerRef.current);
            disconnectGraceTimerRef.current = null;
          }
          if (ringTimeoutRef.current) {
            clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          setCallState('connected');
          attachStreamsToElements();
        } else if (pc.connectionState === 'disconnected') {
          if (!disconnectGraceTimerRef.current) {
            disconnectGraceTimerRef.current = setTimeout(() => {
              if (pcRef.current && pcRef.current.connectionState !== 'connected') {
                cleanupCallResources();
                setCallNotice('Call connection ended.');
              }
            }, 4000);
          }
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupCallResources();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [attachStreamsToElements, cleanupCallResources, sendWs],
  );

  useEffect(() => {
    if (!me?.uid) return;
    let isDisposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (isDisposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws?uid=${encodeURIComponent(me.uid)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({type: 'ping'}));
          }
        }, 20000);
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            onlineUids?: string[];
            fromUid?: string;
            fromName?: string;
            fromAvatar?: string;
            chatId?: string;
            callMode?: CallMode;
            isTyping?: boolean;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
          };

          if (msg.type === 'pong') return;

          if (msg.type === 'presence:update' && Array.isArray(msg.onlineUids)) {
            setOnlineUids(new Set(msg.onlineUids));
            return;
          }

          if (msg.type === 'typing:state' && msg.chatId) {
            const chatId = msg.chatId;
            const active = Boolean(msg.isTyping);
            if (typingTimeoutsRef.current[chatId]) {
              clearTimeout(typingTimeoutsRef.current[chatId]);
              delete typingTimeoutsRef.current[chatId];
            }
            setTypingByChatId((prev) => ({
              ...prev,
              [chatId]: active,
            }));
            if (active) {
              typingTimeoutsRef.current[chatId] = setTimeout(() => {
                setTypingByChatId((prev) => ({
                  ...prev,
                  [chatId]: false,
                }));
                delete typingTimeoutsRef.current[chatId];
              }, 4200);
            }
            return;
          }

          if (msg.type === 'call:offer' && msg.fromUid && msg.chatId && msg.sdp) {
            if (callStateRef.current !== 'idle') {
              sendWs({type: 'call:reject', toUid: msg.fromUid, chatId: msg.chatId});
              return;
            }
            setCallNotice(null);
            setCallSession({
              chatId: msg.chatId,
              peerUid: msg.fromUid,
              peerName: msg.fromName || 'Friend',
              peerAvatar: msg.fromAvatar || '',
              mode: msg.callMode === 'video' ? 'video' : 'audio',
              pendingOffer: msg.sdp,
            });
            setCallState('incoming');
            return;
          }

          if (msg.type === 'call:answer' && msg.sdp && pcRef.current) {
            if (ringTimeoutRef.current) {
              clearTimeout(ringTimeoutRef.current);
              ringTimeoutRef.current = null;
            }
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            for (const ice of pendingIceRef.current) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(ice));
            }
            pendingIceRef.current = [];
            setCallState('connected');
            attachStreamsToElements();
            return;
          }

          if (msg.type === 'call:ice' && msg.candidate) {
            if (pcRef.current && pcRef.current.remoteDescription) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } else {
              pendingIceRef.current.push(msg.candidate);
            }
            return;
          }

          if (msg.type === 'call:reject') {
            cleanupCallResources();
            setCallNotice('Call was declined.');
            return;
          }

          if (msg.type === 'call:hangup') {
            cleanupCallResources();
            return;
          }

          if (msg.type === 'call:unavailable') {
            cleanupCallResources();
            setCallNotice('Friend is currently offline. Send a voice note instead!');
          }
        } catch {
          // Ignore malformed signaling messages
        }
      };

      ws.onclose = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (!isDisposed) {
          reconnectTimer = setTimeout(connect, 1200);
        }
      };
    };

    connect();
    return () => {
      isDisposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      Object.values(typingTimeoutsRef.current).forEach((t) => clearTimeout(t));
      typingTimeoutsRef.current = {};
      wsRef.current?.close();
      wsRef.current = null;
      cleanupCallResources();
    };
  }, [attachStreamsToElements, cleanupCallResources, me?.uid, sendWs]);

  useEffect(() => {
    if (callState !== 'connected') return;
    attachStreamsToElements();
    const id = setInterval(() => {
      setCallElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [attachStreamsToElements, callState]);

  useEffect(() => {
    if (callState !== 'incoming' && callState !== 'calling') return;
    const toneKind = callState === 'incoming' ? 'incoming' : 'outgoing';
    playRingTonePulse(toneKind);
    const id = setInterval(() => {
      playRingTonePulse(toneKind);
    }, 1800);
    return () => clearInterval(id);
  }, [callState]);

  const acquireCallMedia = async (mode: CallMode): Promise<{stream: MediaStream; actualMode: CallMode}> => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Calling is not supported in this browser.');
    }
    if (mode === 'video') {
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({audio: true, video: true});
        return {stream: videoStream, actualMode: 'video'};
      } catch {
        // Fall back to audio-only if camera is unavailable
        const audioStream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
        return {stream: audioStream, actualMode: 'audio'};
      }
    }
    const audioStream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
    return {stream: audioStream, actualMode: 'audio'};
  };

  const sendTyping = useCallback(
    (toUid: string, chatId: string, isTyping: boolean) => {
      if (!me || toUid === me.uid) return;
      sendWs({type: 'typing:state', toUid, chatId, isTyping});
    },
    [me, sendWs],
  );

  const startCall = useCallback(
    async (
      peerUid: string,
      peerName: string,
      peerAvatar: string,
      chatId: string,
      mode: CallMode = 'audio',
    ) => {
      if (!me) return;
      unlockAudioPlayback();
      if (peerUid === me.uid) {
        setCallNotice('You cannot call yourself — open a chat with a friend to call them.');
        return;
      }
      if (callStateRef.current !== 'idle') {
        setCallNotice('You are already in an active call.');
        return;
      }

      setCallNotice(null);
      const wsReady = await ensureWsOpen();
      if (!wsReady) {
        setCallNotice('Live call connection is reconnecting. Please try again in a moment.');
        return;
      }

      try {
        const {stream, actualMode} = await acquireCallMedia(mode);
        localStreamRef.current = stream;
        const pc = createPeerConnection(peerUid, chatId);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        setCallSession({chatId, peerUid, peerName, peerAvatar, mode: actualMode});
        setCallState('calling');
        attachStreamsToElements();

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const sent = sendWs({
          type: 'call:offer',
          toUid: peerUid,
          chatId,
          callMode: actualMode,
          fromName: me.displayName,
          fromAvatar: me.photoUrl,
          sdp: offer,
        });

        if (!sent) {
          cleanupCallResources();
          setCallNotice('Could not reach live call server. Please try again.');
          return;
        }

        ringTimeoutRef.current = setTimeout(() => {
          if (callStateRef.current === 'calling') {
            sendWs({type: 'call:hangup', toUid: peerUid, chatId});
            cleanupCallResources();
            setCallNotice(`${peerName} did not answer.`);
          }
        }, 35000);
      } catch (err) {
        cleanupCallResources();
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('notfound') || msg.includes('device')) {
          setCallNotice('No microphone was found on this device.');
        } else {
          setCallNotice('Microphone permission was denied. Please allow microphone access to call.');
        }
      }
    },
    [attachStreamsToElements, cleanupCallResources, createPeerConnection, ensureWsOpen, me, sendWs],
  );

  const acceptCall = useCallback(async () => {
    const session = callSessionRef.current;
    if (!session || !session.pendingOffer) return;
    unlockAudioPlayback();
    try {
      const {stream, actualMode} = await acquireCallMedia(session.mode);
      localStreamRef.current = stream;
      const pc = createPeerConnection(session.peerUid, session.chatId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(session.pendingOffer));
      for (const ice of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(ice));
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendWs({
        type: 'call:answer',
        toUid: session.peerUid,
        chatId: session.chatId,
        sdp: answer,
      });
      setCallSession((prev) => (prev ? {...prev, mode: actualMode} : prev));
      setCallState('connected');
      attachStreamsToElements();
    } catch {
      cleanupCallResources();
      setCallNotice('Could not access microphone to answer the call.');
    }
  }, [attachStreamsToElements, cleanupCallResources, createPeerConnection, sendWs]);

  const rejectCall = useCallback(() => {
    const session = callSessionRef.current;
    if (session) {
      sendWs({type: 'call:reject', toUid: session.peerUid, chatId: session.chatId});
    }
    cleanupCallResources();
  }, [cleanupCallResources, sendWs]);

  const hangupCall = useCallback(() => {
    const session = callSessionRef.current;
    if (session) {
      sendWs({type: 'call:hangup', toUid: session.peerUid, chatId: session.chatId});
    }
    cleanupCallResources();
  }, [cleanupCallResources, sendWs]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    setIsMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    if (!localStreamRef.current) return;
    setIsCameraOff((prev) => {
      const next = !prev;
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, []);

  return {
    onlineUids,
    typingByChatId,
    callState,
    callSession,
    isMuted,
    isCameraOff,
    callElapsedSec,
    callNotice,
    clearCallNotice: () => setCallNotice(null),
    remoteAudioRef,
    localVideoRef,
    remoteVideoRef,
    sendTyping,
    startCall,
    acceptCall,
    rejectCall,
    hangupCall,
    toggleMute,
    toggleCamera,
  };
}
