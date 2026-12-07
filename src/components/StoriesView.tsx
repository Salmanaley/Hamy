import {
  Camera,
  Eye,
  Image as ImageIcon,
  Play,
  Plus,
  Send,
  Trash2,
  Type,
  Video,
  X,
} from 'lucide-react';
import {useRef, useState} from 'react';
import {getStoryTheme, STORY_THEMES} from '../data/storyThemes';
import {
  deleteMyStory,
  incrementStoryView,
  publishStory,
  uploadChatFile,
} from '../services/hamyService';
import {HAMY_LIMITS, type PublicProfile, type StoryItem, type StoryKind} from '../types/hamy';
import {Avatar} from './Avatar';
import {SnapViewerModal, type ViewerSlide} from './SnapViewerModal';

interface StoriesViewProps {
  me: PublicProfile;
  stories: StoryItem[];
  onOpenCamera: () => void;
}

function formatStoryTime(story: StoryItem): string {
  const ts = story.createdAt;
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  const mins = Math.max(1, Math.floor((Date.now() - ts.toDate().getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function StoriesView({me, stories, onOpenCamera}: StoriesViewProps) {
  const [viewerSlides, setViewerSlides] = useState<ViewerSlide[] | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);

  const [showCreator, setShowCreator] = useState(false);
  const [creatorKind, setCreatorKind] = useState<StoryKind>('image');
  const [textBody, setTextBody] = useState('');
  const [bgTheme, setBgTheme] = useState(STORY_THEMES[0].id);
  const [caption, setCaption] = useState('');
  const [selectedFile, setSelectedFile] = useState<{file: File; previewUrl: string} | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [creatorError, setCreatorError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const openViewer = (list: StoryItem[], startIdx: number) => {
    const slides: ViewerSlide[] = list.map((s) => {
      const kind = s.kind ?? 'image';
      return {
        id: s.storyId,
        mediaUrl: s.mediaUrl,
        caption: s.caption,
        authorName: s.authorName,
        authorAvatar: s.authorAvatar,
        subtitle: `@${s.authorUsername} · ${formatStoryTime(s)}`,
        durationSec: kind === 'video' ? 0 : 7,
        viewCount: s.viewCount,
        mediaKind: kind,
        textBody: s.text,
        bgTheme: s.bgTheme,
      };
    });
    setViewerIndex(startIdx);
    setViewerSlides(slides);
  };

  const resetCreator = () => {
    setSelectedFile((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setTextBody('');
    setCaption('');
    setCreatorError(null);
    setShowCreator(false);
  };

  const handlePickMediaFile = (e: React.ChangeEvent<HTMLInputElement>, targetKind: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCreatorError(null);
    if (file.size > 18_000_000) {
      setCreatorError('File exceeds the 18MB size limit.');
      return;
    }
    setCreatorKind(targetKind);
    setSelectedFile((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return {file, previewUrl: URL.createObjectURL(file)};
    });
  };

  const handlePublishPublicStory = async () => {
    if (publishing) return;
    setCreatorError(null);

    if (creatorKind === 'text' && !textBody.trim()) {
      setCreatorError('Please write something for your Story.');
      return;
    }
    if (creatorKind !== 'text' && !selectedFile) {
      setCreatorError(
        creatorKind === 'video' ? 'Please select a video.' : 'Please select a photo.',
      );
      return;
    }

    setPublishing(true);
    try {
      if (creatorKind === 'text') {
        await publishStory(me, {
          kind: 'text',
          text: textBody,
          bgTheme,
          caption: '',
        });
      } else if (selectedFile) {
        const uploaded = await uploadChatFile(selectedFile.file);
        await publishStory(me, {
          kind: creatorKind,
          mediaUrl: uploaded.mediaUrl,
          caption,
        });
      }
      resetCreator();
    } catch (err) {
      setCreatorError(err instanceof Error ? err.message : 'Could not publish Story.');
    } finally {
      setPublishing(false);
    }
  };

  const selectedTheme = getStoryTheme(bgTheme);

  return (
    <div className="h-full overflow-y-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-none lg:rounded-3xl border-0 lg:border lg:border-slate-200/80 dark:lg:border-white/10 p-4 sm:p-6 space-y-6 shadow-xs">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-extrabold text-xl tracking-tight">Stories</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Public Stories — share photos, videos, or text updates everyone can see.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreator(true)}
          className="px-4 py-2.5 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-xs sm:text-sm hover:brightness-95 transition flex items-center gap-2 min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Story</span>
        </button>
      </div>

      {/* Horizontal Public Story Rings */}
      <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowCreator(true)}
          className="flex flex-col items-center gap-2 shrink-0 min-w-[72px] group"
        >
          <div className="relative">
            <Avatar src={me.photoUrl} name={me.displayName} size="lg" />
            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#FFFC00] text-slate-950 border-2 border-white dark:border-slate-900 flex items-center justify-center">
              <Plus className="w-3.5 h-3.5" />
            </span>
          </div>
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate max-w-[76px]">
            Your Story
          </span>
        </button>

        {stories.map((story, idx) => (
          <button
            key={story.storyId}
            type="button"
            onClick={() => openViewer(stories, idx)}
            className="flex flex-col items-center gap-2 shrink-0 min-w-[72px] group"
          >
            <Avatar src={story.authorAvatar} name={story.authorName} size="lg" hasStoryRing />
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate max-w-[76px]">
              {story.authorName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

      {/* Live Public Community Stories */}
      <section className="space-y-3">
        <h3 className="font-display font-bold text-sm text-slate-800 dark:text-slate-200">
          Public Stories
        </h3>
        {stories.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No public stories yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Be the first to share a public photo, video, or text Story with the community.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreator(true)}
                className="px-4 py-2 rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold min-h-[40px]"
              >
                Post a Story
              </button>
              <button
                type="button"
                onClick={onOpenCamera}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold min-h-[40px] flex items-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Open Camera</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {stories.map((story, idx) => {
              const isMine = story.authorId === me.uid;
              const kind = story.kind ?? 'image';
              const theme = getStoryTheme(story.bgTheme);

              return (
                <div
                  key={story.storyId}
                  className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => openViewer(stories, idx)}
                    className="w-full h-full text-left block"
                  >
                    {kind === 'text' ? (
                      <div
                        className={`w-full h-full p-4 flex items-center justify-center text-center ${theme.cardClass} ${theme.textClass}`}
                      >
                        <p className="font-display font-bold text-sm sm:text-base leading-snug line-clamp-6 whitespace-pre-wrap break-words">
                          {story.text}
                        </p>
                      </div>
                    ) : kind === 'video' ? (
                      <div className="relative w-full h-full bg-black">
                        <video
                          src={story.mediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <span className="w-11 h-11 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-sm">
                            <Play className="w-5 h-5 fill-current ml-0.5" />
                          </span>
                        </div>
                      </div>
                    ) : (
                      <img
                        src={story.mediaUrl}
                        alt={story.caption || story.authorName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    )}

                    <div
                      className={`absolute inset-0 pointer-events-none ${
                        kind === 'text'
                          ? 'bg-gradient-to-t from-black/50 via-transparent to-black/35'
                          : 'bg-gradient-to-t from-black/85 via-black/20 to-black/40'
                      }`}
                    />
                    <div className="absolute top-3 left-3 right-3 flex items-center gap-2">
                      <Avatar src={story.authorAvatar} name={story.authorName} size="sm" hasStoryRing />
                      <div className="min-w-0 text-white">
                        <p className="text-xs font-bold truncate">{story.authorName}</p>
                        <p className="text-[11px] text-white/80 truncate">
                          {formatStoryTime(story)}
                        </p>
                      </div>
                    </div>
                    <div className="absolute bottom-3 left-3 right-3 text-white space-y-1">
                      {story.caption && kind !== 'text' && (
                        <p className="text-xs font-medium line-clamp-2 leading-snug">
                          {story.caption}
                        </p>
                      )}
                      <p className="text-[11px] text-white/80 flex items-center gap-1 font-mono-num">
                        <Eye className="w-3 h-3" />
                        <span>{story.viewCount}</span>
                      </p>
                    </div>
                  </button>

                  {isMine && (
                    <button
                      type="button"
                      onClick={() => void deleteMyStory(story.storyId)}
                      aria-label="Delete story"
                      className="absolute top-2.5 right-2.5 w-9 h-9 rounded-xl bg-black/60 text-white hover:bg-rose-600 transition flex items-center justify-center z-10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Hidden File Pickers */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => handlePickMediaFile(e, 'image')}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/ogg"
        onChange={(e) => handlePickMediaFile(e, 'video')}
        className="hidden"
      />

      {/* Public Story Creator Modal */}
      {showCreator && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">Post a Public Story</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Everyone on Hamy can view this Story
                </p>
              </div>
              <button
                type="button"
                onClick={resetCreator}
                aria-label="Close"
                className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Kind Switcher */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatorKind('image');
                    setCreatorError(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                    creatorKind === 'image'
                      ? 'bg-[#FFFC00] text-slate-950 border-transparent'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatorKind('video');
                    setCreatorError(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                    creatorKind === 'video'
                      ? 'bg-[#FFFC00] text-slate-950 border-transparent'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Video className="w-4 h-4" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatorKind('text');
                    setCreatorError(null);
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                    creatorKind === 'text'
                      ? 'bg-[#FFFC00] text-slate-950 border-transparent'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Type className="w-4 h-4" />
                  <span>Text</span>
                </button>
              </div>

              {creatorKind === 'text' ? (
                <div className="space-y-3">
                  <div
                    className={`rounded-2xl p-5 min-h-[190px] flex items-center justify-center ${selectedTheme.cardClass}`}
                  >
                    <textarea
                      maxLength={HAMY_LIMITS.STORY_TEXT_MAX}
                      value={textBody}
                      onChange={(e) => setTextBody(e.target.value)}
                      placeholder="Write what's on your mind..."
                      rows={4}
                      className={`w-full bg-transparent text-center font-display text-lg font-bold outline-none resize-none placeholder:opacity-60 ${selectedTheme.textClass}`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {STORY_THEMES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setBgTheme(t.id)}
                          aria-label={t.label}
                          className={`w-8 h-8 rounded-full border-2 transition ${t.cardClass} ${
                            bgTheme === t.id
                              ? 'border-slate-900 dark:border-white scale-110'
                              : 'border-transparent opacity-80'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-slate-500 font-mono-num">
                      {textBody.length}/{HAMY_LIMITS.STORY_TEXT_MAX}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {selectedFile &&
                  ((creatorKind === 'image' && selectedFile.file.type.startsWith('image/')) ||
                    (creatorKind === 'video' && selectedFile.file.type.startsWith('video/'))) ? (
                    <div className="rounded-2xl overflow-hidden bg-black flex items-center justify-center max-h-64 relative">
                      {creatorKind === 'video' ? (
                        <video
                          src={selectedFile.previewUrl}
                          controls
                          playsInline
                          className="w-full max-h-64 object-contain"
                        />
                      ) : (
                        <img
                          src={selectedFile.previewUrl}
                          alt="Preview"
                          className="w-full max-h-64 object-contain"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          creatorKind === 'video'
                            ? videoInputRef.current?.click()
                            : imageInputRef.current?.click()
                        }
                        className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/70 text-white text-xs font-semibold hover:bg-black/90"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
                      <p className="text-sm font-semibold">
                        {creatorKind === 'video'
                          ? 'Choose a video for your Story'
                          : 'Choose a photo for your Story'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            creatorKind === 'video'
                              ? videoInputRef.current?.click()
                              : imageInputRef.current?.click()
                          }
                          className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold min-h-[44px]"
                        >
                          {creatorKind === 'video' ? 'Choose Video' : 'Choose Photo'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resetCreator();
                            onOpenCamera();
                          }}
                          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold min-h-[44px] flex items-center gap-1.5"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Camera</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <input
                    type="text"
                    maxLength={HAMY_LIMITS.CAPTION_MAX}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Add an optional caption..."
                    className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                  />
                </div>
              )}

              {creatorError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{creatorError}</p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetCreator}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void handlePublishPublicStory()}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#FFFC00] text-slate-950 text-xs font-bold hover:brightness-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span>{publishing ? 'Publishing...' : 'Publish (Public)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewerSlides && (
        <SnapViewerModal
          slides={viewerSlides}
          initialIndex={viewerIndex}
          onSlideShown={(slide) => {
            const isReal = stories.some((s) => s.storyId === slide.id);
            if (isReal) {
              void incrementStoryView(slide.id);
            }
          }}
          onClose={() => setViewerSlides(null)}
        />
      )}
    </div>
  );
}
