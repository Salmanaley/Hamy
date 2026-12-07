import {Camera, Eye, EyeOff, Flame, KeyRound, LogOut, Moon, Settings, Shield, Sun, User, X} from 'lucide-react';
import {useRef, useState} from 'react';
import {auth, changeOrSetPassword, cleanAuthUsername, mapFirebaseAuthError} from '../firebase';
import {updateMyProfile, uploadSnapMedia} from '../services/hamyService';
import type {PublicProfile} from '../types/hamy';
import {Avatar} from './Avatar';

interface ProfileModalProps {
  me: PublicProfile;
  isDark: boolean;
  initialSection?: 'profile' | 'settings';
  onToggleTheme: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

async function resizeAvatarToSquareDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not read image.'));
      img.src = objectUrl;
    });

    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not process image.');

    const iw = img.naturalWidth || size;
    const ih = img.naturalHeight || size;
    const minSide = Math.min(iw, ih);
    const sx = (iw - minSide) / 2;
    const sy = (ih - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ProfileModal({
  me,
  isDark,
  initialSection = 'profile',
  onToggleTheme,
  onSignOut,
  onClose,
}: ProfileModalProps) {
  const [section, setSection] = useState<'profile' | 'settings'>(initialSection);
  const [displayName, setDisplayName] = useState(me.displayName);
  const [username, setUsername] = useState(me.username);
  const [bio, setBio] = useState(me.bio);
  const [photoUrl, setPhotoUrl] = useState(me.photoUrl);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const hasPasswordProvider =
    auth.currentUser?.providerData.some((p) => p.providerId === 'password') ?? false;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15_000_000) {
      setProfileMessage({type: 'error', text: 'Image must be smaller than 15MB.'});
      return;
    }

    setUploadingPhoto(true);
    setProfileMessage(null);
    try {
      const squareDataUrl = await resizeAvatarToSquareDataUrl(file);
      const uploadedUrl = await uploadSnapMedia(squareDataUrl, 'avatar.jpg');
      setPhotoUrl(uploadedUrl);
      await updateMyProfile(me.uid, {
        displayName,
        username,
        bio,
        photoUrl: uploadedUrl,
      });
      setProfileMessage({type: 'success', text: 'Profile picture updated.'});
    } catch (err) {
      setProfileMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update profile picture.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMessage(null);
    try {
      await updateMyProfile(me.uid, {
        displayName,
        username,
        bio,
        photoUrl,
      });
      setProfileMessage({type: 'success', text: 'Profile changes saved.'});
    } catch (err) {
      setProfileMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save profile changes.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);
    if (newPassword.length < 6) {
      setPasswordMessage({
        type: 'error',
        text: 'New password must be at least 6 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({
        type: 'error',
        text: 'New passwords do not match.',
      });
      return;
    }

    setSavingPassword(true);
    try {
      await changeOrSetPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMessage({
        type: 'success',
        text: hasPasswordProvider
          ? 'Your password has been updated.'
          : 'Password has been linked to your account.',
      });
    } catch (err) {
      setPasswordMessage({
        type: 'error',
        text: mapFirebaseAuthError(err),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-6">
      <div className="w-full sm:max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <h2 className="font-display font-bold text-lg">
            {section === 'settings' ? 'Settings' : 'Your Hamy Profile'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-11 h-11 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Profile / Settings Section Switcher */}
        <div className="px-6 pt-3 pb-1 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setSection('profile')}
              className={`h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                section === 'profile'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Profile</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className={`h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                section === 'settings'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void handleAvatarFileChange(e)}
          className="hidden"
        />

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Avatar + HamyScore Header */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={uploadingPhoto}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Change profile picture"
              className="relative group shrink-0"
            >
              <Avatar src={photoUrl} name={displayName || me.displayName} size="xl" hasStoryRing />
              <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-xl bg-[#FFFC00] text-slate-950 border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-sm group-hover:scale-105 transition">
                <Camera className="w-4 h-4" />
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-display font-bold text-lg truncate">{me.displayName}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 truncate">@{me.username}</p>
              <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1 font-mono-num">
                <Flame className="w-3.5 h-3.5" />
                <span>{me.snapScore} HamyScore</span>
              </p>
              {section === 'profile' && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2 text-xs font-bold text-slate-900 dark:text-[#FFFC00] hover:underline"
                >
                  {uploadingPhoto ? 'Uploading photo...' : 'Change profile photo'}
                </button>
              )}
            </div>
          </div>

          {section === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Username
                </label>
                <input
                  type="text"
                  minLength={3}
                  maxLength={30}
                  required
                  value={username}
                  onChange={(e) => setUsername(cleanAuthUsername(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-mono-num outline-none focus:ring-2 focus:ring-[#FFFC00]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Bio
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                />
              </div>

              {profileMessage && (
                <p
                  className={`text-xs font-semibold ${
                    profileMessage.type === 'success'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {profileMessage.text}
                </p>
              )}

              <button
                type="submit"
                disabled={savingProfile || uploadingPhoto}
                className="w-full h-11 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-sm hover:brightness-95 disabled:opacity-50 transition"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>

              <button
                type="button"
                onClick={() => setSection('settings')}
                className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                <Settings className="w-4 h-4" />
                <span>Open Settings & Password</span>
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Settings Section: Password & Security */}
              <form
                onSubmit={handleSavePassword}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/45 border border-slate-200/80 dark:border-white/10 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-500" />
                    <div>
                      <h3 className="font-display font-bold text-sm">
                        {hasPasswordProvider ? 'Change Password' : 'Set Password'}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Use your username & password anytime to sign in
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center gap-1 shrink-0"
                  >
                    {showPasswords ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    <span>{showPasswords ? 'Hide' : 'Show'}</span>
                  </button>
                </div>

                {hasPasswordProvider && (
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                  />
                )}

                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 characters)"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                />

                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00]"
                />

                {passwordMessage && (
                  <p
                    className={`text-xs font-semibold leading-relaxed ${
                      passwordMessage.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {passwordMessage.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingPassword}
                  className="w-full h-11 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-xs hover:brightness-95 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
                >
                  <Shield className="w-4 h-4" />
                  <span>
                    {savingPassword
                      ? 'Updating...'
                      : hasPasswordProvider
                        ? 'Update Password'
                        : 'Set Password'}
                  </span>
                </button>
              </form>

              {/* Settings Section: Appearance & Account */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Preferences & Account
                </p>
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="flex-1 h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onSignOut}
                    className="h-11 px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
