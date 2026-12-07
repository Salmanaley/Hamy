import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {auth, db, handleFirestoreError, OperationType, registerUsernameAlias} from '../firebase';
import {
  HAMY_LIMITS,
  type ChatMessage,
  type ChatThread,
  type FriendRequest,
  type MessageReactions,
  type PublicProfile,
  type ReactionKey,
  type StoryItem,
  type UserPrivate,
} from '../types/hamy';

function sanitizeString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function normalizeUsername(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, HAMY_LIMITS.USERNAME_MAX);
  if (cleaned.length >= HAMY_LIMITS.USERNAME_MIN) {
    return cleaned;
  }
  return `hamy_${cleaned || 'user'}`.slice(0, HAMY_LIMITS.USERNAME_MAX);
}

function generateId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${randomPart}`.slice(0, HAMY_LIMITS.ID_MAX);
}

export function makeDeterministicChatId(uid1: string, uid2: string): string {
  const [first, second] = uid1 <= uid2 ? [uid1, uid2] : [uid2, uid1];
  return `${first}__${second}`.slice(0, HAMY_LIMITS.ID_MAX);
}

export async function uploadSnapMedia(dataUrl: string, fileName?: string): Promise<string> {
  const response = await fetch('/api/media', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({dataUrl, fileName}),
  });
  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as {error?: string};
    throw new Error(errBody.error || 'Could not save file.');
  }
  const result = (await response.json()) as {mediaUrl: string};
  return result.mediaUrl;
}

export async function uploadChatFile(
  file: File,
): Promise<{mediaUrl: string; fileName: string; fileSize: number}> {
  if (file.size === 0) {
    throw new Error('File is empty.');
  }
  if (file.size > 18_000_000) {
    throw new Error('File exceeds the 18MB size limit.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });

  const response = await fetch('/api/media', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({dataUrl, fileName: file.name}),
  });
  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as {error?: string};
    throw new Error(errBody.error || 'Could not upload file.');
  }
  const result = (await response.json()) as {
    mediaUrl: string;
    fileName?: string;
    fileSize?: number;
  };
  return {
    mediaUrl: result.mediaUrl,
    fileName: sanitizeString(result.fileName || file.name, HAMY_LIMITS.FILE_NAME_MAX) || 'File',
    fileSize: Math.max(0, Math.min(HAMY_LIMITS.FILE_SIZE_MAX, result.fileSize ?? file.size)),
  };
}

export async function ensureUserProfile(
  user: User,
  preferred?: {displayName?: string; username?: string},
): Promise<PublicProfile> {
  const uid = user.uid;
  const userDocPath = `users/${uid}`;
  const publicDocPath = `publicProfiles/${uid}`;

  const defaultDisplayName = sanitizeString(
    preferred?.displayName || user.displayName || user.email?.split('@')[0] || 'Hamy User',
    HAMY_LIMITS.DISPLAY_NAME_MAX,
  );
  const emailPrefix = user.email?.split('@')[0] || uid.slice(0, 8);
  const defaultUsername = preferred?.username
    ? normalizeUsername(preferred.username)
    : user.email?.endsWith('@users.hamy.app')
      ? normalizeUsername(emailPrefix)
      : normalizeUsername(`${emailPrefix}_${uid.slice(0, 4)}`);
  const photoUrl = sanitizeString(user.photoURL || '', HAMY_LIMITS.PHOTO_URL_MAX);

  try {
    const publicSnap = await getDoc(doc(db, 'publicProfiles', uid));
    if (publicSnap.exists()) {
      const existingData = publicSnap.data() as Partial<PublicProfile>;
      const needsPreferredSync =
        Boolean(preferred?.displayName && existingData.displayName !== defaultDisplayName) ||
        Boolean(preferred?.username && existingData.username !== defaultUsername);

      if (existingData.visibility !== 'public' || needsPreferredSync) {
        const patch: Record<string, unknown> = {
          visibility: 'public',
          updatedAt: serverTimestamp(),
        };
        if (preferred?.displayName) patch.displayName = defaultDisplayName;
        if (preferred?.username) patch.username = defaultUsername;
        await updateDoc(doc(db, 'publicProfiles', uid), patch);
        if (preferred?.displayName || preferred?.username) {
          await updateDoc(doc(db, 'users', uid), {
            ...(preferred?.displayName ? {displayName: defaultDisplayName} : {}),
            ...(preferred?.username ? {username: defaultUsername} : {}),
            updatedAt: serverTimestamp(),
          });
        }
        const refreshed = await getDoc(doc(db, 'publicProfiles', uid));
        const synced = refreshed.data() as PublicProfile;
        void registerUsernameAlias(user, synced.username || defaultUsername);
        return synced;
      }

      if (existingData.username) {
        void registerUsernameAlias(user, existingData.username);
      }
      return existingData as PublicProfile;
    }

    const privateSnap = await getDoc(doc(db, 'users', uid));
    if (!privateSnap.exists()) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        email: sanitizeString(user.email || 'user@hamy.app', 160),
        displayName: defaultDisplayName,
        username: defaultUsername,
        photoUrl,
        snapScore: 10,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'publicProfiles', uid), {
      uid,
      username: defaultUsername,
      displayName: defaultDisplayName,
      photoUrl,
      bio: 'New to Hamy',
      snapScore: 10,
      visibility: 'public',
      updatedAt: serverTimestamp(),
    });

    void registerUsernameAlias(user, defaultUsername);

    const created = await getDoc(doc(db, 'publicProfiles', uid));
    return created.data() as PublicProfile;
  } catch (error) {
    return handleFirestoreError(error, OperationType.WRITE, `${userDocPath} | ${publicDocPath}`);
  }
}

export async function updateMyProfile(
  uid: string,
  updates: {displayName: string; username: string; bio: string; photoUrl?: string},
): Promise<void> {
  const cleanName = sanitizeString(updates.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX) || 'Hamy User';
  const cleanUsername = normalizeUsername(updates.username);
  const cleanBio = sanitizeString(updates.bio, HAMY_LIMITS.BIO_MAX);

  if (auth.currentUser && auth.currentUser.uid === uid) {
    await registerUsernameAlias(auth.currentUser, cleanUsername);
  }

  const publicPatch: Record<string, unknown> = {
    displayName: cleanName,
    username: cleanUsername,
    bio: cleanBio,
    updatedAt: serverTimestamp(),
  };
  const privatePatch: Record<string, unknown> = {
    displayName: cleanName,
    username: cleanUsername,
    updatedAt: serverTimestamp(),
  };

  if (updates.photoUrl !== undefined) {
    const cleanPhoto = sanitizeString(updates.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX);
    publicPatch.photoUrl = cleanPhoto;
    privatePatch.photoUrl = cleanPhoto;
  }

  try {
    await updateDoc(doc(db, 'publicProfiles', uid), publicPatch);
    await updateDoc(doc(db, 'users', uid), privatePatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
  }
}

export function subscribeMyPrivateUser(
  uid: string,
  onData: (user: UserPrivate | null) => void,
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      onData(snapshot.exists() ? (snapshot.data() as UserPrivate) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path),
  );
}

export function subscribePublicProfiles(
  onData: (profiles: PublicProfile[]) => void,
): Unsubscribe {
  const path = 'publicProfiles';
  const q = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as PublicProfile)
        .sort((a, b) => (b.snapScore || 0) - (a.snapScore || 0));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function searchPublicProfilesByUsername(rawQuery: string): Promise<PublicProfile[]> {
  const clean = rawQuery
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '');
  if (!clean) return [];

  const path = 'publicProfiles';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      where('username', '>=', clean),
      where('username', '<=', `${clean}\uf8ff`),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicProfile);
  } catch {
    // Fallback if composite index is not yet created
    try {
      const fallbackQ = query(
        collection(db, path),
        where('visibility', '==', 'public'),
        limit(200),
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs
        .map((d) => d.data() as PublicProfile)
        .filter(
          (p) =>
            p.username.toLowerCase().includes(clean) ||
            p.displayName.toLowerCase().includes(clean),
        )
        .slice(0, 20);
    } catch (error) {
      return handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export function subscribeMyFriendRequests(
  uid: string,
  onData: (requests: FriendRequest[]) => void,
): Unsubscribe {
  const path = 'friendRequests';
  const q = query(
    collection(db, path),
    where('participantIds', 'array-contains', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as FriendRequest)
        .sort((a, b) => {
          const ta =
            a.updatedAt && typeof a.updatedAt.toMillis === 'function'
              ? a.updatedAt.toMillis()
              : 0;
          const tb =
            b.updatedAt && typeof b.updatedAt.toMillis === 'function'
              ? b.updatedAt.toMillis()
              : 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function sendFriendRequest(
  me: PublicProfile,
  peer: PublicProfile,
): Promise<'sent' | 'accepted' | 'already_pending' | 'already_friends'> {
  if (me.uid === peer.uid) return 'already_friends';
  const requestId = makeDeterministicChatId(me.uid, peer.uid);
  const path = `friendRequests/${requestId}`;
  const participantIds: [string, string] =
    me.uid <= peer.uid ? [me.uid, peer.uid] : [peer.uid, me.uid];

  try {
    const existingSnap = await getDoc(doc(db, 'friendRequests', requestId));
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as FriendRequest;
      if (existing.status === 'accepted') return 'already_friends';
      if (existing.status === 'pending') {
        if (existing.toUid === me.uid) {
          await respondToFriendRequest(existing, me, 'accepted');
          return 'accepted';
        }
        return 'already_pending';
      }
      // Re-send if previously declined
      await updateDoc(doc(db, 'friendRequests', requestId), {
        fromUid: me.uid,
        fromName: sanitizeString(me.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX) || 'Hamy User',
        fromUsername: normalizeUsername(me.username),
        fromAvatar: sanitizeString(me.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
        toUid: peer.uid,
        toName: sanitizeString(peer.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX) || 'Hamy User',
        toUsername: normalizeUsername(peer.username),
        toAvatar: sanitizeString(peer.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
      return 'sent';
    }

    await setDoc(doc(db, 'friendRequests', requestId), {
      requestId,
      participantIds,
      fromUid: me.uid,
      fromName: sanitizeString(me.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX) || 'Hamy User',
      fromUsername: normalizeUsername(me.username),
      fromAvatar: sanitizeString(me.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      toUid: peer.uid,
      toName: sanitizeString(peer.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX) || 'Hamy User',
      toUsername: normalizeUsername(peer.username),
      toAvatar: sanitizeString(peer.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'sent';
  } catch (error) {
    return handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function respondToFriendRequest(
  req: FriendRequest,
  me: PublicProfile,
  status: 'accepted' | 'declined',
): Promise<void> {
  const path = `friendRequests/${req.requestId}`;
  try {
    await updateDoc(doc(db, 'friendRequests', req.requestId), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (status === 'accepted') {
      const peerUid = req.fromUid === me.uid ? req.toUid : req.fromUid;
      const peerName = req.fromUid === me.uid ? req.toName : req.fromName;
      const peerUsername = req.fromUid === me.uid ? req.toUsername : req.fromUsername;
      const peerAvatar = req.fromUid === me.uid ? req.toAvatar : req.fromAvatar;
      await openOrCreateChat(me, {
        uid: peerUid,
        displayName: peerName,
        username: peerUsername,
        photoUrl: peerAvatar,
        bio: '',
        snapScore: 0,
        visibility: 'public',
        updatedAt: req.updatedAt,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFriendOrCancelRequest(requestId: string): Promise<void> {
  const path = `friendRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMyChats(
  uid: string,
  onData: (chats: ChatThread[]) => void,
): Unsubscribe {
  const path = 'chats';
  const q = query(
    collection(db, path),
    where('participantIds', 'array-contains', uid),
    limit(40),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as ChatThread)
        .sort((a, b) => {
          const ta = a.updatedAt && typeof a.updatedAt.toMillis === 'function' ? a.updatedAt.toMillis() : 0;
          const tb = b.updatedAt && typeof b.updatedAt.toMillis === 'function' ? b.updatedAt.toMillis() : 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function openOrCreateChat(
  me: PublicProfile,
  peer: PublicProfile,
): Promise<ChatThread> {
  const [userAProfile, userBProfile] =
    me.uid <= peer.uid ? [me, peer] : [peer, me];
  const chatId = makeDeterministicChatId(me.uid, peer.uid);
  const path = `chats/${chatId}`;

  try {
    const existingSnap = await getDoc(doc(db, 'chats', chatId));
    if (existingSnap.exists()) {
      return existingSnap.data() as ChatThread;
    }

    await setDoc(doc(db, 'chats', chatId), {
      chatId,
      participantIds: [userAProfile.uid, userBProfile.uid],
      userA: userAProfile.uid,
      userB: userBProfile.uid,
      userAName: sanitizeString(userAProfile.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      userBName: sanitizeString(userBProfile.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      userAAvatar: sanitizeString(userAProfile.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      userBAvatar: sanitizeString(userBProfile.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      streakCount: 1,
      lastActivityType: 'empty',
      lastSenderId: me.uid,
      lastPreview: 'Tap to start chatting',
      unreadForA: 0,
      unreadForB: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdSnap = await getDoc(doc(db, 'chats', chatId));
    return createdSnap.data() as ChatThread;
  } catch (error) {
    return handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeChatMessages(
  chatId: string,
  onData: (messages: ChatMessage[]) => void,
): Unsubscribe {
  const path = `chats/${chatId}/messages`;
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(60),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as ChatMessage).reverse();
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function sendTextMessage(
  chat: ChatThread,
  sender: PublicProfile,
  rawText: string,
  replyPreview?: string,
  isOneView = false,
): Promise<void> {
  const text = sanitizeString(rawText, HAMY_LIMITS.TEXT_MAX);
  if (!text) return;

  const messageId = generateId('msg');
  const msgPath = `chats/${chat.chatId}/messages/${messageId}`;
  const isSenderA = sender.uid === chat.userA;
  const isSelfChat = chat.userA === chat.userB;
  const cleanReply = replyPreview ? sanitizeString(replyPreview, HAMY_LIMITS.REPLY_MAX) : '';

  try {
    await setDoc(doc(db, 'chats', chat.chatId, 'messages', messageId), {
      messageId,
      chatId: chat.chatId,
      senderId: sender.uid,
      senderName: sanitizeString(sender.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      kind: 'text',
      text,
      mediaUrl: '',
      caption: '',
      replyPreview: cleanReply,
      reactions: {},
      durationSec: 0,
      isOneView,
      isOpened: false,
      isSaved: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'chats', chat.chatId), {
      lastActivityType: 'text',
      lastSenderId: sender.uid,
      lastPreview: isOneView
        ? '1x secret message'
        : sanitizeString(text, HAMY_LIMITS.PREVIEW_MAX),
      unreadForA: isSelfChat ? 0 : isSenderA ? 0 : increment(1),
      unreadForB: isSelfChat ? 0 : isSenderA ? increment(1) : 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export async function sendVoiceMessage(
  chat: ChatThread,
  sender: PublicProfile,
  params: {
    mediaUrl: string;
    durationSec: number;
    replyPreview?: string;
  },
): Promise<void> {
  const messageId = generateId('voice');
  const msgPath = `chats/${chat.chatId}/messages/${messageId}`;
  const isSenderA = sender.uid === chat.userA;
  const isSelfChat = chat.userA === chat.userB;
  const clampedDuration = Math.max(1, Math.min(HAMY_LIMITS.DURATION_MAX, Math.round(params.durationSec)));
  const cleanReply = params.replyPreview ? sanitizeString(params.replyPreview, HAMY_LIMITS.REPLY_MAX) : '';

  try {
    await setDoc(doc(db, 'chats', chat.chatId, 'messages', messageId), {
      messageId,
      chatId: chat.chatId,
      senderId: sender.uid,
      senderName: sanitizeString(sender.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      kind: 'voice',
      text: '',
      mediaUrl: sanitizeString(params.mediaUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      caption: '',
      replyPreview: cleanReply,
      reactions: {},
      durationSec: clampedDuration,
      isOpened: false,
      isSaved: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'chats', chat.chatId), {
      lastActivityType: 'voice',
      lastSenderId: sender.uid,
      lastPreview: `Voice message (${clampedDuration}s)`,
      unreadForA: isSelfChat ? 0 : isSenderA ? 0 : increment(1),
      unreadForB: isSelfChat ? 0 : isSenderA ? increment(1) : 0,
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'publicProfiles', sender.uid), {
      snapScore: increment(2),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export async function sendSnapMessage(
  chat: ChatThread,
  sender: PublicProfile,
  params: {
    mediaUrl: string;
    caption: string;
    durationSec: number;
  },
): Promise<void> {
  const messageId = generateId('snap');
  const msgPath = `chats/${chat.chatId}/messages/${messageId}`;
  const isSenderA = sender.uid === chat.userA;
  const isSelfChat = chat.userA === chat.userB;
  const clampedDuration = Math.max(0, Math.min(HAMY_LIMITS.DURATION_MAX, Math.round(params.durationSec)));
  const cleanCaption = sanitizeString(params.caption, HAMY_LIMITS.CAPTION_MAX);

  try {
    await setDoc(doc(db, 'chats', chat.chatId, 'messages', messageId), {
      messageId,
      chatId: chat.chatId,
      senderId: sender.uid,
      senderName: sanitizeString(sender.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      kind: 'snap',
      text: '',
      mediaUrl: sanitizeString(params.mediaUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      caption: cleanCaption,
      durationSec: clampedDuration,
      isOpened: false,
      isSaved: clampedDuration === 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const nextStreak =
      chat.lastSenderId && chat.lastSenderId !== sender.uid ? chat.streakCount + 1 : chat.streakCount;

    await updateDoc(doc(db, 'chats', chat.chatId), {
      streakCount: nextStreak,
      lastActivityType: 'snap',
      lastSenderId: sender.uid,
      lastPreview: cleanCaption ? `Snap: ${cleanCaption}`.slice(0, HAMY_LIMITS.PREVIEW_MAX) : 'Sent a new Snap',
      unreadForA: isSelfChat ? 1 : isSenderA ? 0 : increment(1),
      unreadForB: isSelfChat ? 0 : isSenderA ? increment(1) : 0,
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'publicProfiles', sender.uid), {
      snapScore: increment(5),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', sender.uid), {
      snapScore: increment(5),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export async function sendAttachmentMessage(
  chat: ChatThread,
  sender: PublicProfile,
  params: {
    kind: 'snap' | 'video' | 'document';
    mediaUrl: string;
    caption?: string;
    fileName?: string;
    fileSize?: number;
    durationSec?: number;
    isOneView?: boolean;
    replyPreview?: string;
  },
): Promise<void> {
  const messageId = generateId(params.kind);
  const msgPath = `chats/${chat.chatId}/messages/${messageId}`;
  const isSenderA = sender.uid === chat.userA;
  const isSelfChat = chat.userA === chat.userB;
  const isOneView = params.kind === 'document' ? false : Boolean(params.isOneView);
  const cleanCaption = sanitizeString(params.caption ?? '', HAMY_LIMITS.CAPTION_MAX);
  const cleanFileName = sanitizeString(params.fileName ?? '', HAMY_LIMITS.FILE_NAME_MAX);
  const cleanFileSize = Math.max(
    0,
    Math.min(HAMY_LIMITS.FILE_SIZE_MAX, Math.round(params.fileSize ?? 0)),
  );
  const cleanReply = params.replyPreview
    ? sanitizeString(params.replyPreview, HAMY_LIMITS.REPLY_MAX)
    : '';
  const clampedDuration =
    params.kind === 'snap' && isOneView
      ? Math.max(1, Math.min(HAMY_LIMITS.DURATION_MAX, Math.round(params.durationSec ?? 8)))
      : 0;

  const previewLabel =
    params.kind === 'document'
      ? `Document: ${cleanFileName || 'File'}`
      : params.kind === 'video'
        ? isOneView
          ? '1x secret video'
          : cleanCaption
            ? `Video: ${cleanCaption}`
            : 'New video'
        : isOneView
          ? '1x secret photo'
          : cleanCaption
            ? `Photo: ${cleanCaption}`
            : 'New photo';

  try {
    await setDoc(doc(db, 'chats', chat.chatId, 'messages', messageId), {
      messageId,
      chatId: chat.chatId,
      senderId: sender.uid,
      senderName: sanitizeString(sender.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      kind: params.kind,
      text: '',
      mediaUrl: sanitizeString(params.mediaUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      caption: cleanCaption,
      fileName: cleanFileName,
      fileSize: cleanFileSize,
      replyPreview: cleanReply,
      reactions: {},
      durationSec: clampedDuration,
      isOneView,
      isOpened: false,
      isSaved: !isOneView,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'chats', chat.chatId), {
      lastActivityType: params.kind,
      lastSenderId: sender.uid,
      lastPreview: sanitizeString(previewLabel, HAMY_LIMITS.PREVIEW_MAX),
      unreadForA: isSelfChat ? 0 : isSenderA ? 0 : increment(1),
      unreadForB: isSelfChat ? 0 : isSenderA ? increment(1) : 0,
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'publicProfiles', sender.uid), {
      snapScore: increment(3),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export async function markSnapOpened(
  chat: ChatThread,
  message: ChatMessage,
  viewerUid: string,
): Promise<void> {
  const msgPath = `chats/${chat.chatId}/messages/${message.messageId}`;
  const isViewerA = viewerUid === chat.userA;

  const openedPreview =
    message.kind === 'text'
      ? 'Opened 1x message'
      : message.kind === 'video'
        ? 'Watched 1x video'
        : 'Opened Snap';

  try {
    if (!message.isOpened) {
      await updateDoc(doc(db, 'chats', chat.chatId, 'messages', message.messageId), {
        isOpened: true,
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'chats', chat.chatId), {
      lastActivityType: 'opened',
      lastSenderId: viewerUid,
      lastPreview: openedPreview,
      unreadForA: isViewerA ? 0 : chat.unreadForA,
      unreadForB: !isViewerA ? 0 : chat.unreadForB,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}

export async function toggleMessageSaved(
  chatId: string,
  message: ChatMessage,
): Promise<void> {
  if (message.isOneView) return;
  const msgPath = `chats/${chatId}/messages/${message.messageId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', message.messageId), {
      isSaved: !message.isSaved,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}

export async function addMessageReaction(
  chatId: string,
  message: ChatMessage,
  key: ReactionKey,
): Promise<void> {
  const msgPath = `chats/${chatId}/messages/${message.messageId}`;
  const current: MessageReactions = message.reactions ?? {};
  const nextCount = Math.min(1000, (current[key] ?? 0) + 1);
  const nextReactions: MessageReactions = {
    ...current,
    [key]: nextCount,
  };
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', message.messageId), {
      reactions: nextReactions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}

export async function clearChatUnread(chat: ChatThread, viewerUid: string): Promise<void> {
  const isViewerA = viewerUid === chat.userA;
  const myUnread = isViewerA ? chat.unreadForA : chat.unreadForB;
  if (myUnread <= 0) return;

  try {
    await updateDoc(doc(db, 'chats', chat.chatId), {
      unreadForA: isViewerA ? 0 : chat.unreadForA,
      unreadForB: !isViewerA ? 0 : chat.unreadForB,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chat.chatId}`);
  }
}

export function subscribeStories(onData: (stories: StoryItem[]) => void): Unsubscribe {
  const path = 'stories';
  const q = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(30),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as StoryItem)
        .sort((a, b) => {
          const ta = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
          const tb = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function publishStory(
  author: PublicProfile,
  params: {
    kind?: 'image' | 'video' | 'text';
    mediaUrl?: string;
    text?: string;
    bgTheme?: string;
    caption?: string;
  },
): Promise<void> {
  const storyId = generateId('story');
  const path = `stories/${storyId}`;
  const kind = params.kind ?? 'image';
  const cleanMediaUrl = sanitizeString(params.mediaUrl ?? '', HAMY_LIMITS.PHOTO_URL_MAX);
  const cleanText = sanitizeString(params.text ?? '', HAMY_LIMITS.STORY_TEXT_MAX);
  const cleanCaption = sanitizeString(params.caption ?? '', HAMY_LIMITS.CAPTION_MAX);
  const cleanTheme = sanitizeString(params.bgTheme ?? 'amber', 32) || 'amber';

  if (kind === 'text' && !cleanText) {
    throw new Error('Please enter text for your Story.');
  }
  if (kind !== 'text' && !cleanMediaUrl) {
    throw new Error('Please select a photo or video.');
  }

  try {
    await setDoc(doc(db, 'stories', storyId), {
      storyId,
      authorId: author.uid,
      authorName: sanitizeString(author.displayName, HAMY_LIMITS.DISPLAY_NAME_MAX),
      authorUsername: normalizeUsername(author.username),
      authorAvatar: sanitizeString(author.photoUrl, HAMY_LIMITS.PHOTO_URL_MAX),
      kind,
      mediaUrl: cleanMediaUrl,
      text: cleanText,
      bgTheme: cleanTheme,
      caption: cleanCaption,
      viewCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'publicProfiles', author.uid), {
      snapScore: increment(10),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', author.uid), {
      snapScore: increment(10),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function incrementStoryView(storyId: string): Promise<void> {
  const path = `stories/${storyId}`;
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      viewCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMyStory(storyId: string): Promise<void> {
  const path = `stories/${storyId}`;
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
