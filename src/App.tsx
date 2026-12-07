import {onAuthStateChanged} from 'firebase/auth';
import {
  Bell,
  Camera,
  Check,
  Clock,
  FileText,
  Flame,
  MessageSquare,
  Mic,
  Phone,
  Search,
  Settings,
  Sparkles,
  Square,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {AuthLanding, HamyLogo} from './components/AuthLanding';
import {Avatar} from './components/Avatar';
import {CameraStudio} from './components/CameraStudio';
import {ChatThreadView} from './components/ChatThreadView';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ProfileModal} from './components/ProfileModal';
import {SnapViewerModal, type ViewerSlide} from './components/SnapViewerModal';
import {StoriesView} from './components/StoriesView';
import {VoiceCallOverlay} from './components/VoiceCallOverlay';
import {
  auth,
  mapFirebaseAuthError,
  signInWithGoogle,
  signInWithUsernamePassword,
  signOutUser,
} from './firebase';
import {useVoiceChat} from './hooks/useVoiceChat';
import {
  ensureUserProfile,
  incrementStoryView,
  openOrCreateChat,
  removeFriendOrCancelRequest,
  respondToFriendRequest,
  searchPublicProfilesByUsername,
  sendFriendRequest,
  subscribeMyChats,
  subscribeMyFriendRequests,
  subscribePublicProfiles,
  subscribeStories,
} from './services/hamyService';
import type {ChatThread, FriendRequest, NavTab, PublicProfile, StoryItem} from './types/hamy';
import {playFriendNotificationSound} from './utils/soundEffects';

function formatRelativeChatTime(chat: ChatThread): string {
  const ts = chat.updatedAt;
  if (!ts || typeof ts.toDate !== 'function') return 'Now';
  const mins = Math.max(1, Math.floor((Date.now() - ts.toDate().getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function HamyWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [me, setMe] = useState<PublicProfile | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [cameraTargetChatId, setCameraTargetChatId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteSearchResults, setRemoteSearchResults] = useState<PublicProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [busyFriendId, setBusyFriendId] = useState<string | null>(null);
  const [friendNotice, setFriendNotice] = useState<string | null>(null);
  const [dismissedRequestIds, setDismissedRequestIds] = useState<Set<string>>(new Set());

  const [profileModalSection, setProfileModalSection] = useState<'profile' | 'settings' | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [quickViewerSlides, setQuickViewerSlides] = useState<ViewerSlide[] | null>(null);

  const knownIncomingIdsRef = useRef<Set<string> | null>(null);
  const voiceChat = useVoiceChat(me);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setMe(null);
        setChats([]);
        setFriendRequests([]);
        knownIncomingIdsRef.current = null;
        setAuthReady(true);
        return;
      }
      try {
        const profile = await ensureUserProfile(user);
        setMe(profile);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Could not load profile.');
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !me?.uid) return;
    const unsubProfiles = subscribePublicProfiles((list) => {
      setProfiles(list);
      const updatedMe = list.find((p) => p.uid === me.uid);
      if (updatedMe) setMe(updatedMe);
    });
    const unsubChats = subscribeMyChats(me.uid, (list) => {
      setChats(list);
    });
    const unsubStories = subscribeStories((list) => {
      setStories(list);
    });
    const unsubRequests = subscribeMyFriendRequests(me.uid, (list) => {
      const incomingPending = list.filter((r) => r.toUid === me.uid && r.status === 'pending');
      if (knownIncomingIdsRef.current === null) {
        knownIncomingIdsRef.current = new Set(incomingPending.map((r) => r.requestId));
      } else {
        const hasNew = incomingPending.some((r) => !knownIncomingIdsRef.current!.has(r.requestId));
        if (hasNew) {
          playFriendNotificationSound();
          setDismissedRequestIds((prev) => {
            const next = new Set(prev);
            incomingPending.forEach((r) => next.delete(r.requestId));
            return next;
          });
        }
        knownIncomingIdsRef.current = new Set(incomingPending.map((r) => r.requestId));
      }
      setFriendRequests(list);
    });

    return () => {
      unsubProfiles();
      unsubChats();
      unsubStories();
      unsubRequests();
    };
  }, [authReady, me?.uid]);

  // Live instant server-side username lookup when typing in search
  useEffect(() => {
    const clean = searchQuery.trim().replace(/^@+/, '').toLowerCase();
    if (!me?.uid || !clean) {
      setRemoteSearchResults([]);
      setSearchingUsers(false);
      return;
    }

    let cancelled = false;
    setSearchingUsers(true);
    const timer = setTimeout(() => {
      void searchPublicProfilesByUsername(clean)
        .then((res) => {
          if (!cancelled) {
            setRemoteSearchResults(res.filter((p) => p.uid !== me.uid));
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingUsers(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [me?.uid, searchQuery]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  const handleSignInWithUsername = async (username: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await signInWithUsernamePassword(username, password);
      const profile = await ensureUserProfile(user);
      setMe(profile);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignInWithGoogle = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleOpenPeerChat = async (peer: PublicProfile): Promise<ChatThread> => {
    if (!me) throw new Error('You must sign in first.');
    const chat = await openOrCreateChat(me, peer);
    setSelectedChatId(chat.chatId);
    setActiveTab('chats');
    return chat;
  };

  const handleOpenSelfChat = async (): Promise<ChatThread> => {
    if (!me) throw new Error('You must sign in first.');
    return handleOpenPeerChat(me);
  };

  const handleSendFriendRequest = async (peer: PublicProfile) => {
    if (!me || busyFriendId) return;
    setBusyFriendId(peer.uid);
    try {
      const result = await sendFriendRequest(me, peer);
      if (result === 'accepted') {
        setFriendNotice(`You and @${peer.username} are now friends!`);
      } else if (result === 'sent') {
        setFriendNotice(`Friend request sent to @${peer.username}.`);
      } else if (result === 'already_pending') {
        setFriendNotice(`Friend request to @${peer.username} is already pending.`);
      } else {
        setFriendNotice(`You are already friends with @${peer.username}.`);
      }
    } catch (err) {
      setFriendNotice(err instanceof Error ? err.message : 'Could not send friend request.');
    } finally {
      setBusyFriendId(null);
    }
  };

  const handleRespondFriendRequest = async (
    req: FriendRequest,
    status: 'accepted' | 'declined',
  ) => {
    if (!me || busyFriendId) return;
    setBusyFriendId(req.requestId);
    try {
      await respondToFriendRequest(req, me, status);
      if (status === 'accepted') {
        setFriendNotice(`Accepted friend request from @${req.fromUsername}!`);
      } else {
        setFriendNotice(`Declined friend request from @${req.fromUsername}.`);
      }
    } catch (err) {
      setFriendNotice(err instanceof Error ? err.message : 'Could not update friend request.');
    } finally {
      setBusyFriendId(null);
    }
  };

  const handleCancelFriendRequest = async (requestId: string, username: string) => {
    if (busyFriendId) return;
    setBusyFriendId(requestId);
    try {
      await removeFriendOrCancelRequest(requestId);
      setFriendNotice(`Removed friend request for @${username}.`);
    } catch (err) {
      setFriendNotice(err instanceof Error ? err.message : 'Could not cancel friend request.');
    } finally {
      setBusyFriendId(null);
    }
  };

  const selectedChat = useMemo(
    () => chats.find((c) => c.chatId === selectedChatId) ?? null,
    [chats, selectedChatId],
  );

  const incomingRequests = useMemo(
    () => (me ? friendRequests.filter((r) => r.toUid === me.uid && r.status === 'pending') : []),
    [friendRequests, me],
  );

  const visibleNotificationRequests = useMemo(
    () => incomingRequests.filter((r) => !dismissedRequestIds.has(r.requestId)),
    [dismissedRequestIds, incomingRequests],
  );

  const requestByPeerUid = useMemo(() => {
    const map = new Map<string, FriendRequest>();
    if (!me) return map;
    for (const r of friendRequests) {
      const peerUid = r.fromUid === me.uid ? r.toUid : r.fromUid;
      map.set(peerUid, r);
    }
    return map;
  }, [friendRequests, me]);

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().replace(/^@+/, '').toLowerCase();
    if (!q || !me) return chats;
    return chats.filter((c) => {
      const peerUid = c.userA === me.uid ? c.userB : c.userA;
      const livePeer = profiles.find((p) => p.uid === peerUid);
      const peerName = livePeer?.displayName || (c.userA === me.uid ? c.userBName : c.userAName);
      const peerUsername = livePeer?.username || '';
      return (
        peerName.toLowerCase().includes(q) ||
        peerUsername.toLowerCase().includes(q) ||
        c.lastPreview.toLowerCase().includes(q)
      );
    });
  }, [chats, me, profiles, searchQuery]);

  const filteredProfiles = useMemo(() => {
    if (!me) return [];
    const q = searchQuery.trim().replace(/^@+/, '').toLowerCase();
    const mergedMap = new Map<string, PublicProfile>();
    for (const p of profiles) {
      if (p.uid !== me.uid) mergedMap.set(p.uid, p);
    }
    for (const p of remoteSearchResults) {
      if (p.uid !== me.uid) mergedMap.set(p.uid, p);
    }
    const allPeers = Array.from(mergedMap.values());
    if (!q) {
      return allPeers;
    }
    return allPeers
      .filter((p) => p.username.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q))
      .sort((a, b) => {
        const aExact = a.username.toLowerCase() === q ? 1 : 0;
        const bExact = b.username.toLowerCase() === q ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        const aStarts = a.username.toLowerCase().startsWith(q) ? 1 : 0;
        const bStarts = b.username.toLowerCase().startsWith(q) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return (b.snapScore || 0) - (a.snapScore || 0);
      });
  }, [me, profiles, remoteSearchResults, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#090B10] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <HamyLogo size={46} />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Opening Hamy...
          </p>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <AuthLanding
        loading={authLoading}
        error={authError}
        onSignInWithUsername={handleSignInWithUsername}
        onSignInWithGoogle={handleSignInWithGoogle}
      />
    );
  }

  const allStoriesPreview = stories.slice(0, 8);

  const getChatPeer = (chat: ChatThread) => {
    const isSelf = chat.userA === chat.userB;
    const peerUid = isSelf ? me.uid : chat.userA === me.uid ? chat.userB : chat.userA;
    const livePeer = isSelf ? me : profiles.find((p) => p.uid === peerUid);
    return {
      uid: peerUid,
      isSelf,
      isOnline: !isSelf && voiceChat.onlineUids.has(peerUid),
      name: isSelf
        ? `${me.displayName} (My Notes)`
        : livePeer?.displayName || (chat.userA === me.uid ? chat.userBName : chat.userAName),
      avatar: isSelf
        ? me.photoUrl
        : livePeer?.photoUrl ?? (chat.userA === me.uid ? chat.userBAvatar : chat.userAAvatar),
      unread: chat.userA === me.uid ? chat.unreadForA : chat.unreadForB,
    };
  };

  const renderPeerFriendAction = (peer: PublicProfile, compact = false) => {
    const req = requestByPeerUid.get(peer.uid);
    const isBusy = busyFriendId === peer.uid || (req && busyFriendId === req.requestId);

    if (req?.status === 'accepted') {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          {!compact && (
            <span className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              <span>Friends</span>
            </span>
          )}
          <button
            type="button"
            onClick={async () => {
              const chat = await handleOpenPeerChat(peer);
              void voiceChat.startCall(peer.uid, peer.displayName, peer.photoUrl, chat.chatId, 'audio');
            }}
            aria-label={`Call ${peer.displayName}`}
            className="w-10 h-10 rounded-xl bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition flex items-center justify-center"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleOpenPeerChat(peer)}
            className="px-3 h-10 rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 transition whitespace-nowrap"
          >
            Chat
          </button>
        </div>
      );
    }

    if (req?.status === 'pending' && req.toUid === me.uid) {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={Boolean(isBusy)}
            onClick={() => void handleRespondFriendRequest(req, 'accepted')}
            className="px-3 h-10 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50 transition flex items-center gap-1 whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Accept</span>
          </button>
          {!compact && (
            <button
              type="button"
              disabled={Boolean(isBusy)}
              onClick={() => void handleRespondFriendRequest(req, 'declined')}
              aria-label={`Decline ${peer.displayName}`}
              className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      );
    }

    if (req?.status === 'pending' && req.fromUid === me.uid) {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={Boolean(isBusy)}
            onClick={() => void handleCancelFriendRequest(req.requestId, peer.username)}
            className="px-3 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 transition flex items-center gap-1.5 whitespace-nowrap"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Requested</span>
          </button>
          {!compact && (
            <button
              type="button"
              onClick={() => void handleOpenPeerChat(peer)}
              className="px-3 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              Chat
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5 shrink-0">
        {!compact && (
          <button
            type="button"
            onClick={async () => {
              const chat = await handleOpenPeerChat(peer);
              void voiceChat.startCall(peer.uid, peer.displayName, peer.photoUrl, chat.chatId, 'audio');
            }}
            aria-label={`Call ${peer.displayName}`}
            className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-emerald-500 hover:text-white transition flex items-center justify-center"
          >
            <Phone className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          disabled={Boolean(isBusy)}
          onClick={() => void handleSendFriendRequest(peer)}
          className="px-3 h-10 rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 disabled:opacity-50 transition flex items-center gap-1.5 whitespace-nowrap"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{isBusy ? 'Sending...' : 'Add Friend'}</span>
        </button>
      </div>
    );
  };

  const renderChatListPanel = () => {
    const hasSearch = searchQuery.trim().length > 0;
    return (
      <div className="flex flex-col h-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-none lg:rounded-3xl border-0 lg:border lg:border-slate-200/80 dark:lg:border-white/10 overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-200/80 dark:border-white/10 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search @username or chats..."
              className="w-full h-11 pl-10 pr-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-[#FFFC00] transition"
            />
            {hasSearch && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="w-8 h-8 rounded-lg absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Story Strip */}
          {allStoriesPreview.length > 0 && (
            <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pt-1">
              {allStoriesPreview.map((story) => (
                <button
                  key={story.storyId}
                  type="button"
                  onClick={() =>
                    setQuickViewerSlides([
                      {
                        id: story.storyId,
                        mediaUrl: story.mediaUrl,
                        caption: story.caption,
                        authorName: story.authorName,
                        authorAvatar: story.authorAvatar,
                        subtitle: `@${story.authorUsername}`,
                        durationSec: story.kind === 'video' ? 0 : 7,
                        viewCount: story.viewCount,
                        mediaKind: story.kind ?? 'image',
                        textBody: story.text,
                        bgTheme: story.bgTheme,
                      },
                    ])
                  }
                  className="flex flex-col items-center gap-1 shrink-0 min-w-[54px]"
                >
                  <Avatar src={story.authorAvatar} name={story.authorName} size="md" hasStoryRing />
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 truncate max-w-[56px]">
                    {story.authorName.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5">
          {/* Instant People Search Results in Chats Tab */}
          {hasSearch && (
            <div className="p-3 bg-slate-50/80 dark:bg-slate-800/35 space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  People on Hamy
                </p>
                {searchingUsers && (
                  <span className="text-[11px] text-slate-400">Searching...</span>
                )}
              </div>
              {filteredProfiles.length === 0 && !searchingUsers ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 px-1 py-1">
                  No user found matching &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {filteredProfiles.slice(0, 5).map((peer) => (
                    <div
                      key={peer.uid}
                      className="p-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenPeerChat(peer)}
                        className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                      >
                        <Avatar src={peer.photoUrl} name={peer.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{peer.displayName}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-num">
                            @{peer.username}
                          </p>
                        </div>
                      </button>
                      {renderPeerFriendAction(peer, true)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {filteredChats.length === 0 ? (
            !hasSearch && (
              <div className="p-6 text-center space-y-4">
                <p className="font-display font-bold text-base">No conversations yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Search any @username above to add a friend, or open the Friends list to start a call.
                </p>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenSelfChat()}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-xs hover:brightness-95 transition min-h-[44px]"
                  >
                    Open My Notes (Test)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('friends')}
                    className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition min-h-[44px]"
                  >
                    Find Friends
                  </button>
                </div>
              </div>
            )
          ) : (
            filteredChats.map((chat) => {
              const peer = getChatPeer(chat);
              const isSelected = selectedChatId === chat.chatId && activeTab === 'chats';
              const isSnapUnread = chat.lastActivityType === 'snap' && peer.unread > 0;
              const isVoiceUnread = chat.lastActivityType === 'voice' && peer.unread > 0;
              const isVideoUnread = chat.lastActivityType === 'video' && peer.unread > 0;
              const isDocUnread = chat.lastActivityType === 'document' && peer.unread > 0;
              const isTextUnread = chat.lastActivityType === 'text' && peer.unread > 0;
              const isTyping = voiceChat.typingByChatId[chat.chatId] === true;

              return (
                <button
                  key={chat.chatId}
                  type="button"
                  onClick={() => {
                    setSelectedChatId(chat.chatId);
                    setActiveTab('chats');
                  }}
                  className={`w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition min-h-[68px] ${
                    isSelected
                      ? 'bg-slate-100/90 dark:bg-slate-800/75'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      <Avatar src={peer.avatar} name={peer.name} size="md" />
                      {peer.isOnline && (
                        <span
                          title="Online"
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {peer.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isSnapUnread ? (
                          <Square className="w-3 h-3 text-rose-500 fill-rose-500 shrink-0" />
                        ) : isVideoUnread ? (
                          <Video className="w-3 h-3 text-violet-500 shrink-0" />
                        ) : isDocUnread ? (
                          <FileText className="w-3 h-3 text-sky-500 shrink-0" />
                        ) : isVoiceUnread ? (
                          <Mic className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : isTextUnread ? (
                          <MessageSquare className="w-3 h-3 text-sky-500 fill-sky-500 shrink-0" />
                        ) : (
                          <Square className="w-3 h-3 text-slate-400 shrink-0" />
                        )}
                        <span
                          className={`truncate ${
                            isTyping
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : peer.unread > 0
                                ? 'font-semibold text-slate-900 dark:text-slate-100'
                                : ''
                          }`}
                        >
                          {isTyping ? 'Typing...' : isSnapUnread ? 'New Snap' : chat.lastPreview}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num shrink-0">{formatRelativeChatTime(chat)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-num text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-0.5">
                      <span>{chat.streakCount}</span>
                      <Flame className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderFriendsDirectory = () => (
    <div className="h-full overflow-y-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-none lg:rounded-3xl border-0 lg:border lg:border-slate-200/80 dark:lg:border-white/10 p-4 sm:p-6 space-y-5 shadow-xs">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-extrabold text-xl tracking-tight">Hamy Friends</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Search any @username to add friends, accept requests, or start a call.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleOpenSelfChat()}
          className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 font-semibold text-xs min-h-[44px] whitespace-nowrap shrink-0"
        >
          My Notes
        </button>
      </div>

      {/* Incoming Friend Requests Notification Section */}
      {incomingRequests.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#FFFC00]/20 dark:bg-[#FFFC00]/10 border border-[#FFFC00]/60 dark:border-[#FFFC00]/30 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600 dark:text-[#FFFC00]" />
              <span>Friend Requests ({incomingRequests.length})</span>
            </h3>
          </div>
          <div className="space-y-2">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={req.fromAvatar} name={req.fromName} size="sm" />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-sm truncate">{req.fromName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono-num">
                      @{req.fromUsername} wants to add you
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyFriendId === req.requestId}
                    onClick={() => void handleRespondFriendRequest(req, 'accepted')}
                    className="px-3 h-10 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50 transition flex items-center gap-1 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept Friend</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyFriendId === req.requestId}
                    onClick={() => void handleRespondFriendRequest(req, 'declined')}
                    aria-label="Decline friend request"
                    className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Type @username or display name..."
          className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="w-8 h-8 rounded-lg absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {searchingUsers && (
        <p className="text-xs text-slate-500 dark:text-slate-400">Searching username...</p>
      )}

      <div className="divide-y divide-slate-100 dark:divide-white/5">
        {filteredProfiles.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="font-display font-bold text-sm">
              {searchQuery.trim() ? 'No matching users found' : 'No other users yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              {searchQuery.trim()
                ? `Double-check the exact @username for "${searchQuery.trim()}".`
                : 'Share your Hamy link with friends or open another tab to test real-time chat.'}
            </p>
          </div>
        ) : (
          filteredProfiles.map((peer) => {
            const isOnline = voiceChat.onlineUids.has(peer.uid);
            return (
              <div
                key={peer.uid}
                className="py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar src={peer.photoUrl} name={peer.displayName} size="md" />
                    {isOnline && (
                      <span
                        title="Online"
                        className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-display font-bold text-sm truncate">{peer.displayName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{peer.username} ·{' '}
                      <span className="font-mono-num">{peer.snapScore} HamyScore</span>
                      {isOnline ? ' · Online' : ''}
                    </p>
                  </div>
                </div>

                {renderPeerFriendAction(peer, false)}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const tabTitles: Record<NavTab, string> = {
    chats: 'Chats',
    camera: 'Camera',
    stories: 'Stories',
    friends: 'Friends',
  };

  const selectedChatPeer = selectedChat ? getChatPeer(selectedChat) : null;
  const activeIncomingBanner = visibleNotificationRequests[0] ?? null;

  return (
    <div className="h-screen flex flex-col bg-[#F4F6FA] dark:bg-[#090B10] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Desktop 3-Zone Top Bar */}
      <header className="hidden lg:flex h-14 px-6 border-b border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <HamyLogo size={30} />
          <span className="font-display text-lg font-extrabold tracking-tight">Hamy</span>
        </div>

        <nav className="flex items-center gap-7 text-sm font-medium">
          {(
            [
              {id: 'chats', label: 'Chats', badge: 0},
              {id: 'camera', label: 'Camera', badge: 0},
              {id: 'stories', label: 'Stories', badge: 0},
              {id: 'friends', label: 'Friends', badge: incomingRequests.length},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1.5 border-b-2 transition whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                activeTab === item.id
                  ? 'border-slate-900 dark:border-[#FFFC00] text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setProfileModalSection('settings')}
            aria-label="Open Settings"
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCameraTargetChatId(selectedChatId);
              setActiveTab('camera');
            }}
            className="px-4 py-2 rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 transition flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Camera className="w-4 h-4" />
            <span>Take Snap</span>
          </button>
        </div>
      </header>

      {/* Mobile Sticky Header (52px) */}
      <header className="lg:hidden h-[52px] px-4 border-b border-slate-200/80 dark:border-white/10 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl flex items-center justify-between gap-3 shrink-0 z-30">
        <button
          type="button"
          onClick={() => setProfileModalSection('profile')}
          aria-label="Your profile"
          className="min-w-[44px] min-h-[44px] flex items-center justify-start"
        >
          <Avatar src={me.photoUrl} name={me.displayName} size="sm" />
        </button>

        <h1 className="font-display font-bold text-base truncate">{tabTitles[activeTab]}</h1>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setProfileModalSection('settings')}
            aria-label="Settings"
            className="min-w-[40px] min-h-[44px] flex items-center justify-center text-slate-600 dark:text-slate-300"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCameraTargetChatId(selectedChatId);
              setActiveTab(activeTab === 'camera' ? 'chats' : 'camera');
            }}
            aria-label="Take Snap"
            className="min-w-[40px] min-h-[44px] flex items-center justify-end text-slate-900 dark:text-[#FFFC00]"
          >
            <Camera className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content Grid */}
      <main className="flex-1 min-h-0 w-full max-w-7xl mx-auto lg:px-6 lg:py-5 pb-[60px] lg:pb-5 grid grid-cols-1 lg:grid-cols-[330px_1fr_300px] lg:gap-6">
        {/* Left Rail (Desktop Chats List) */}
        <aside className="hidden lg:block min-h-0 h-full">
          {renderChatListPanel()}
        </aside>

        {/* Center Focal Viewport */}
        <section className="min-h-0 h-full">
          {/* Mobile View */}
          <div className="h-full lg:hidden">
            {activeTab === 'chats' &&
              (selectedChat && selectedChatPeer ? (
                <ChatThreadView
                  me={me}
                  chat={selectedChat}
                  peerNameOverride={selectedChatPeer.name}
                  peerAvatarOverride={selectedChatPeer.avatar}
                  isPeerOnline={selectedChatPeer.isOnline}
                  isPeerTyping={voiceChat.typingByChatId[selectedChat.chatId] === true}
                  onTypingChange={voiceChat.sendTyping}
                  onStartVoiceCall={(pUid, pName, pAvatar, cId, mode) =>
                    void voiceChat.startCall(pUid, pName, pAvatar, cId, mode)
                  }
                  onBack={() => setSelectedChatId(null)}
                  onOpenCameraForChat={(chatId) => {
                    setCameraTargetChatId(chatId);
                    setActiveTab('camera');
                  }}
                />
              ) : (
                renderChatListPanel()
              ))}

            {activeTab === 'camera' && (
              <CameraStudio
                me={me}
                chats={chats}
                profiles={profiles}
                initialTargetChatId={cameraTargetChatId}
                onSentSnap={(chat) => {
                  setSelectedChatId(chat.chatId);
                  setActiveTab('chats');
                }}
                onPublishedStory={() => setActiveTab('stories')}
                onStartSelfChat={handleOpenSelfChat}
                onStartPeerChat={handleOpenPeerChat}
              />
            )}

            {activeTab === 'stories' && (
              <StoriesView
                me={me}
                stories={stories}
                onOpenCamera={() => setActiveTab('camera')}
              />
            )}

            {activeTab === 'friends' && renderFriendsDirectory()}
          </div>

          {/* Desktop View */}
          <div className="hidden lg:block h-full">
            {activeTab === 'camera' && (
              <CameraStudio
                me={me}
                chats={chats}
                profiles={profiles}
                initialTargetChatId={cameraTargetChatId}
                onSentSnap={(chat) => {
                  setSelectedChatId(chat.chatId);
                  setActiveTab('chats');
                }}
                onPublishedStory={() => setActiveTab('stories')}
                onStartSelfChat={handleOpenSelfChat}
                onStartPeerChat={handleOpenPeerChat}
              />
            )}

            {activeTab === 'stories' && (
              <StoriesView
                me={me}
                stories={stories}
                onOpenCamera={() => setActiveTab('camera')}
              />
            )}

            {activeTab === 'friends' && renderFriendsDirectory()}

            {activeTab === 'chats' &&
              (selectedChat && selectedChatPeer ? (
                <ChatThreadView
                  me={me}
                  chat={selectedChat}
                  peerNameOverride={selectedChatPeer.name}
                  peerAvatarOverride={selectedChatPeer.avatar}
                  isPeerOnline={selectedChatPeer.isOnline}
                  isPeerTyping={voiceChat.typingByChatId[selectedChat.chatId] === true}
                  onTypingChange={voiceChat.sendTyping}
                  onStartVoiceCall={(pUid, pName, pAvatar, cId, mode) =>
                    void voiceChat.startCall(pUid, pName, pAvatar, cId, mode)
                  }
                  onOpenCameraForChat={(chatId) => {
                    setCameraTargetChatId(chatId);
                    setActiveTab('camera');
                  }}
                />
              ) : (
                <div className="h-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-3xl border border-slate-200/80 dark:border-white/10 flex flex-col items-center justify-center p-8 text-center space-y-5 shadow-xs">
                  <HamyLogo size={56} />
                  <div className="space-y-2 max-w-md">
                    <h2 className="font-display font-extrabold text-2xl tracking-tight">
                      Welcome to Hamy, {me.displayName.split(' ')[0]}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      Pick a friend on the left, open the camera to send a timed Snap, or watch today&apos;s public Stories.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('camera')}
                      className="px-5 py-3 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-sm hover:brightness-95 transition flex items-center gap-2 min-h-[44px]"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Open Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenSelfChat()}
                      className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-800 font-semibold text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition min-h-[44px]"
                    >
                      Try Test Chat
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </section>

        {/* Right Rail (Desktop Profile + Spotlight) */}
        <aside className="hidden lg:flex flex-col gap-5 min-h-0 h-full overflow-y-auto no-scrollbar">
          {/* User Profile Card */}
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-3xl border border-slate-200/80 dark:border-white/10 p-5 space-y-4 shadow-xs">
            <div className="flex items-center gap-3.5">
              <Avatar src={me.photoUrl} name={me.displayName} size="lg" hasStoryRing />
              <div className="min-w-0">
                <p className="font-display font-bold text-base truncate">{me.displayName}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">@{me.username}</p>
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 mt-1 font-mono-num flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5" />
                  <span>{me.snapScore} HamyScore</span>
                </p>
              </div>
            </div>
            {me.bio && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {me.bio}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProfileModalSection('profile')}
                className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition min-h-[40px]"
              >
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => setProfileModalSection('settings')}
                className="py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 text-white dark:text-slate-100 text-xs font-semibold hover:opacity-90 transition flex items-center justify-center gap-1.5 min-h-[40px]"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            </div>
          </div>

          {/* Spotlight Stories Preview */}
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-3xl border border-slate-200/80 dark:border-white/10 p-5 space-y-3.5 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Today&apos;s Stories</span>
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('stories')}
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline"
              >
                See all
              </button>
            </div>

            {allStoriesPreview.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No public stories yet. Open Stories to post a photo, video, or text update.
              </p>
            ) : (
              <div className="space-y-3">
                {allStoriesPreview.slice(0, 3).map((story) => {
                  const kind = story.kind ?? 'image';
                  return (
                    <button
                      key={story.storyId}
                      type="button"
                      onClick={() =>
                        setQuickViewerSlides([
                          {
                            id: story.storyId,
                            mediaUrl: story.mediaUrl,
                            caption: story.caption,
                            authorName: story.authorName,
                            authorAvatar: story.authorAvatar,
                            subtitle: `@${story.authorUsername}`,
                            durationSec: kind === 'video' ? 0 : 7,
                            viewCount: story.viewCount,
                            mediaKind: kind,
                            textBody: story.text,
                            bgTheme: story.bgTheme,
                          },
                        ])
                      }
                      className="w-full flex items-center gap-3 text-left p-2 -mx-2 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                    >
                      {kind === 'text' ? (
                        <div className="w-12 h-16 rounded-xl shrink-0 bg-[#FFFC00] text-slate-950 flex items-center justify-center p-1.5 text-[10px] font-bold text-center leading-tight">
                          {story.text?.slice(0, 22) || 'Text'}
                        </div>
                      ) : kind === 'video' ? (
                        <div className="w-12 h-16 rounded-xl shrink-0 bg-slate-900 text-[#FFFC00] flex items-center justify-center">
                          <Video className="w-5 h-5" />
                        </div>
                      ) : (
                        <img
                          src={story.mediaUrl}
                          alt={story.caption}
                          referrerPolicy="no-referrer"
                          className="w-12 h-16 rounded-xl object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{story.authorName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                          {story.caption || story.text || 'New Story'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </main>

      {/* Mobile Bottom Navigation Bar (60px) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 h-[60px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-white/10 grid grid-cols-4 items-center z-30">
        {(
          [
            {id: 'chats', label: 'Chats', Icon: MessageSquare, badge: 0},
            {id: 'camera', label: 'Camera', Icon: Camera, badge: 0},
            {id: 'stories', label: 'Stories', Icon: Sparkles, badge: 0},
            {id: 'friends', label: 'Friends', Icon: Users, badge: incomingRequests.length},
          ] as const
        ).map(({id, label, Icon, badge}) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition ${
                active
                  ? 'text-slate-950 dark:text-[#FFFC00] font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] leading-none">{label}</span>
            </button>
          );
        })}
      </nav>

      {profileModalSection && (
        <ProfileModal
          me={me}
          isDark={isDark}
          initialSection={profileModalSection}
          onToggleTheme={toggleTheme}
          onSignOut={() => {
            setProfileModalSection(null);
            void signOutUser();
          }}
          onClose={() => setProfileModalSection(null)}
        />
      )}

      {quickViewerSlides && (
        <SnapViewerModal
          slides={quickViewerSlides}
          onSlideShown={(slide) => {
            const isReal = stories.some((s) => s.storyId === slide.id);
            if (isReal) {
              void incrementStoryView(slide.id);
            }
          }}
          onClose={() => setQuickViewerSlides(null)}
        />
      )}

      {/* Real-time Incoming Friend Request Toast Notification */}
      {activeIncomingBanner && (
        <div className="fixed top-16 right-4 sm:right-6 z-40 w-[calc(100%-32px)] max-w-sm bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-[#FFFC00] rounded-2xl p-3.5 shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                src={activeIncomingBanner.fromAvatar}
                name={activeIncomingBanner.fromName}
                size="sm"
                hasStoryRing
              />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {activeIncomingBanner.fromName} wants to be friends
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-num">
                  @{activeIncomingBanner.fromUsername} · Friend Request
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setDismissedRequestIds((prev) => {
                  const next = new Set(prev);
                  next.add(activeIncomingBanner.requestId);
                  return next;
                })
              }
              aria-label="Dismiss notification"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyFriendId === activeIncomingBanner.requestId}
              onClick={() => void handleRespondFriendRequest(activeIncomingBanner, 'accepted')}
              className="flex-1 h-9 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-xs hover:brightness-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Accept Friend</span>
            </button>
            <button
              type="button"
              disabled={busyFriendId === activeIncomingBanner.requestId}
              onClick={() => void handleRespondFriendRequest(activeIncomingBanner, 'declined')}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {friendNotice && (
        <div className="fixed bottom-20 lg:bottom-6 left-4 sm:left-6 z-50 max-w-sm bg-slate-900 text-white border border-slate-700 rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3 text-xs">
          <span>{friendNotice}</span>
          <button
            type="button"
            onClick={() => setFriendNotice(null)}
            aria-label="Close notice"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {voiceChat.callNotice && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 max-w-sm bg-slate-900 text-white border border-slate-700 rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3 text-xs">
          <span>{voiceChat.callNotice}</span>
          <button
            type="button"
            onClick={voiceChat.clearCallNotice}
            aria-label="Close notice"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <VoiceCallOverlay
        callState={voiceChat.callState}
        session={voiceChat.callSession}
        isMuted={voiceChat.isMuted}
        isCameraOff={voiceChat.isCameraOff}
        elapsedSec={voiceChat.callElapsedSec}
        remoteAudioRef={voiceChat.remoteAudioRef}
        localVideoRef={voiceChat.localVideoRef}
        remoteVideoRef={voiceChat.remoteVideoRef}
        onAccept={() => void voiceChat.acceptCall()}
        onReject={voiceChat.rejectCall}
        onHangup={voiceChat.hangupCall}
        onToggleMute={voiceChat.toggleMute}
        onToggleCamera={voiceChat.toggleCamera}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HamyWorkspace />
    </ErrorBoundary>
  );
}
