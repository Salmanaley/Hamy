import {
  ArrowRight,
  Camera,
  Eye,
  EyeOff,
  Flame,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {useState} from 'react';
import {cleanAuthUsername} from '../firebase';

interface AuthLandingProps {
  loading: boolean;
  error: string | null;
  onSignInWithUsername: (username: string, password: string) => Promise<void>;
  onSignInWithGoogle: () => Promise<void>;
}

export function HamyLogo({size = 32}: {size?: number}) {
  return (
    <div
      style={{width: size, height: size}}
      className="rounded-xl bg-[#FFFC00] border border-slate-950/15 flex items-center justify-center shrink-0 shadow-sm"
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className="w-[74%] h-[74%] text-slate-950"
        aria-label="Hamy Tiger Logo"
      >
        {/* Dynamic leaping tiger body silhouette */}
        <path
          d="M27.4 10.2c-.5-.8-1.4-1.3-2.3-1.3l-.9-1.6c-.2-.3-.7-.3-.8.1l-.5 1.5c-.6.1-1.3.4-1.9.9l-2.3 1.8c-1.5 1.1-3.4 1.6-5.3 1.4-2.1-.2-4.2.5-5.8 1.9l-1.9 1.6c-1.1.9-2.5 1.1-3.7.5-.4-.2-.8.2-.6.6.8 1.6 2.7 2.2 4.4 1.5l1.3-.5c-.3 1.1-.9 2.2-1.8 3l-1.3 1.1c-.4.3-.3 1 .2 1.2.9.3 1.9.1 2.6-.6l1.7-1.6c1-.9 1.7-2 2.1-3.2 1.1-.4 2.4-.5 3.8-.3 1.3.2 2.6-.1 3.7-.7l1.9 2.2c.4.5 1.1.7 1.7.4.5-.2.7-.8.4-1.3l-1.6-2.4c.7-.7 1.2-1.5 1.5-2.4h1.3c.6 0 1.2-.3 1.5-.9l1.2-1.9c.3-.5.3-1.2-.2-1.8Z"
          fill="currentColor"
        />
        {/* Outstretched front leaping paw */}
        <path
          d="M22.2 13.7l3.3 1.2c.5.2.9-.3.7-.8-.3-.6-.9-1.1-1.6-1.3l-2-.6-.4 1.5Z"
          fill="currentColor"
        />
        {/* Tiger stripes cut out in Hamy yellow */}
        <path
          d="M11.6 13.8l-.8 2.4M14.3 13.5l-.6 2.5M17.1 13l-.4 2.5"
          stroke="#FFFC00"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        {/* Sharp tiger eye */}
        <circle cx="24.5" cy="10.7" r="0.65" fill="#FFFC00" />
      </svg>
    </div>
  );
}

export function AuthLanding({
  loading,
  error,
  onSignInWithUsername,
  onSignInWithGoogle,
}: AuthLandingProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    await onSignInWithUsername(username, password);
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#090B10] text-slate-900 dark:text-slate-100 flex flex-col relative overflow-x-hidden">
      {/* 2026 Ambient Radial Highlights */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-[#FFFC00]/20 dark:bg-[#FFFC00]/10 blur-3xl" />
        <div className="absolute -bottom-32 right-0 w-[440px] h-[440px] rounded-full bg-amber-400/15 dark:bg-amber-500/10 blur-3xl" />
      </div>

      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <HamyLogo size={36} />
          <div className="flex items-baseline gap-2">
            <span className="font-display text-xl font-extrabold tracking-tight">Hamy</span>
            <span className="font-mono-num text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              2026
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void onSignInWithGoogle()}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-[#FFFC00] text-white dark:text-slate-950 font-semibold text-xs hover:opacity-90 transition min-h-[40px] whitespace-nowrap"
        >
          {loading ? 'Signing in...' : 'Continue with Google'}
        </button>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-6 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Column: Sign In Card */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-balance">
              Instant chats, disappearing snaps & public Stories.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Sign in with Google or use your Hamy username and password to message friends, share 1x media, and boost your HamyScore.
            </p>
          </div>

          {/* 2026 Glass Auth Box */}
          <div className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl rounded-3xl border border-slate-200/90 dark:border-white/10 p-5 sm:p-6 shadow-xl shadow-slate-950/5 dark:shadow-black/40 space-y-5 max-w-md">
            <div>
              <h2 className="font-display font-bold text-lg">Sign in to Hamy</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Enter your username and password or continue with Google
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-200 text-xs leading-relaxed">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={30}
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={username}
                    onChange={(e) => setUsername(cleanAuthUsername(e.target.value))}
                    placeholder="your_username"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-sm font-mono-num outline-none focus:ring-2 focus:ring-[#FFFC00] transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-10 pr-11 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-sm outline-none focus:ring-2 focus:ring-[#FFFC00] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="w-10 h-10 absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-[#FFFC00] text-slate-950 font-bold text-sm border border-slate-950/15 hover:brightness-95 active:scale-[0.99] disabled:opacity-50 transition flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                or
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void onSignInWithGoogle()}
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-800 dark:text-slate-100 font-semibold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Continue with Google</span>
            </button>
          </div>
        </div>

        {/* Right Column: 2026 Modern UI Showcase Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-end">
          <div className="w-full max-w-[390px] rounded-[32px] bg-slate-950 text-white p-5 border border-white/10 shadow-2xl space-y-4">
            {/* Showcase Top Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <HamyLogo size={38} />
                <div>
                  <p className="font-display font-extrabold text-sm">Hamy 2026</p>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                    <span>Real-time live chat</span>
                  </p>
                </div>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-white/10 text-[#FFFC00] font-mono-num text-xs font-bold flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" />
                <span>HamyScore</span>
              </div>
            </div>

            {/* Live Conversation Preview */}
            <div className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[#FFFC00] text-slate-950 font-bold text-xs flex items-center justify-center shrink-0">
                  H
                </div>
                <div className="px-3.5 py-2 rounded-2xl rounded-tl-sm bg-white/10 text-xs text-slate-100 leading-relaxed">
                  Hey! Check out this 1x snap and the new public Story.
                </div>
              </div>

              <div className="flex justify-end">
                <div className="px-3.5 py-2 rounded-2xl rounded-tr-sm bg-[#FFFC00] text-slate-950 text-xs font-semibold">
                  Just opened it — looks amazing!
                </div>
              </div>

              {/* Ephemeral One-View Card */}
              <div className="p-3 rounded-2xl bg-violet-500/20 border border-violet-400/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-violet-500 text-white flex items-center justify-center shrink-0">
                    <Camera className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-white">1x Photo & Video</p>
                    <p className="text-[11px] text-violet-200 font-mono-num">
                      View-once privacy
                    </p>
                  </div>
                </div>
                <ShieldCheck className="w-4 h-4 text-violet-300 shrink-0" />
              </div>

              {/* Live Typing Dots */}
              <div className="flex items-center gap-2 pt-1">
                <div className="flex items-center gap-1 px-3 py-2 rounded-2xl bg-white/10">
                  <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-[#FFFC00]" />
                  <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-[#FFFC00]" />
                  <span className="hamy-typing-dot w-1.5 h-1.5 rounded-full bg-[#FFFC00]" />
                </div>
                <span className="text-[11px] text-emerald-400 font-medium">Typing...</span>
              </div>
            </div>

            {/* Feature Strip */}
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="p-2.5 rounded-2xl bg-white/5 border border-white/5 space-y-1">
                <Camera className="w-4 h-4 text-[#FFFC00] mx-auto" />
                <p className="text-[11px] font-semibold">HD Camera</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-white/5 border border-white/5 space-y-1">
                <MessageSquare className="w-4 h-4 text-emerald-400 mx-auto" />
                <p className="text-[11px] font-semibold">Voice & Docs</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-white/5 border border-white/5 space-y-1">
                <Sparkles className="w-4 h-4 text-amber-400 mx-auto" />
                <p className="text-[11px] font-semibold">Public Stories</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
