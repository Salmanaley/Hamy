import type {Timestamp} from 'firebase/firestore';

export type NavTab = 'chats' | 'camera' | 'stories' | 'friends';

export type SnapFilterId = 'normal' | 'warm' | 'noir' | 'cinema' | 'vivid';

export type ReactionKey = 'heart' | 'laugh' | 'fire' | 'wow' | 'clap';

export type MessageReactions = Partial<Record<ReactionKey, number>>;

export interface UserPrivate {
  uid: string;
  email: string;
  displayName: string;
  username: string;
  photoUrl: string;
  snapScore: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  photoUrl: string;
  bio: string;
  snapScore: number;
  visibility: 'public';
  updatedAt: Timestamp;
}

export type ChatActivityType =
  | 'empty'
  | 'text'
  | 'snap'
  | 'voice'
  | 'video'
  | 'document'
  | 'opened'
  | 'saved';

export interface ChatThread {
  chatId: string;
  participantIds: [string, string];
  userA: string;
  userB: string;
  userAName: string;
  userBName: string;
  userAAvatar: string;
  userBAvatar: string;
  streakCount: number;
  lastActivityType: ChatActivityType;
  lastSenderId: string;
  lastPreview: string;
  unreadForA: number;
  unreadForB: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type MessageKind = 'text' | 'snap' | 'voice' | 'video' | 'document';

export interface ChatMessage {
  messageId: string;
  chatId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  text: string;
  mediaUrl: string;
  caption: string;
  durationSec: number;
  isOpened: boolean;
  isSaved: boolean;
  isOneView?: boolean;
  fileName?: string;
  fileSize?: number;
  replyPreview?: string;
  reactions?: MessageReactions;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StoryKind = 'image' | 'video' | 'text';

export interface StoryItem {
  storyId: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  kind?: StoryKind;
  mediaUrl: string;
  text?: string;
  bgTheme?: string;
  caption: string;
  viewCount: number;
  visibility: 'public';
  createdAt: Timestamp;
  updatedAt: Timestamp;
  isFeatured?: boolean;
  locationLabel?: string;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'declined';

export interface FriendRequest {
  requestId: string;
  participantIds: [string, string];
  fromUid: string;
  fromName: string;
  fromUsername: string;
  fromAvatar: string;
  toUid: string;
  toName: string;
  toUsername: string;
  toAvatar: string;
  status: FriendRequestStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export const HAMY_LIMITS = {
  ID_MAX: 128,
  USERNAME_MIN: 3,
  USERNAME_MAX: 30,
  DISPLAY_NAME_MAX: 80,
  PHOTO_URL_MAX: 500,
  BIO_MAX: 140,
  TEXT_MAX: 1000,
  STORY_TEXT_MAX: 500,
  CAPTION_MAX: 140,
  FILE_NAME_MAX: 160,
  FILE_SIZE_MAX: 20_000_000,
  REPLY_MAX: 140,
  PREVIEW_MAX: 160,
  DURATION_MAX: 180,
  USERNAME_REGEX: /^[a-z0-9_.]+$/,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
} as const;
