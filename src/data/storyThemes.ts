export interface StoryThemeOption {
  id: string;
  label: string;
  cardClass: string;
  textClass: string;
}

export const STORY_THEMES: StoryThemeOption[] = [
  {
    id: 'amber',
    label: 'Hamy Gold',
    cardClass: 'bg-gradient-to-br from-[#FFFC00] via-amber-300 to-orange-400',
    textClass: 'text-slate-950',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    cardClass: 'bg-gradient-to-br from-slate-900 via-slate-800 to-zinc-950',
    textClass: 'text-white',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    cardClass: 'bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700',
    textClass: 'text-white',
  },
  {
    id: 'coral',
    label: 'Sunset',
    cardClass: 'bg-gradient-to-br from-rose-500 via-pink-600 to-amber-500',
    textClass: 'text-white',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    cardClass: 'bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-700',
    textClass: 'text-white',
  },
];

export function getStoryTheme(themeId?: string): StoryThemeOption {
  return STORY_THEMES.find((t) => t.id === themeId) ?? STORY_THEMES[0];
}
