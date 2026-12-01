/**
 * Official GitHub Linguist dot colors for rapid visual language scanning.
 * Pure lookup with neutral Radix slate fallback for unlisted languages.
 */
const LANGUAGE_COLORS: Record<string, string> = {
  typescript: '#3178C6',
  javascript: '#F1E05A',
  go: '#00ADD8',
  rust: '#DEA584',
  python: '#3572A5',
  zig: '#EC915C',
  c: '#555555',
  'c++': '#F34B7D',
  'c#': '#178600',
  java: '#B07219',
  kotlin: '#A97BFF',
  swift: '#F05138',
  ruby: '#701516',
  php: '#4F5D95',
  shell: '#89E051',
  bash: '#89E051',
  dockerfile: '#384D54',
  html: '#E34C26',
  css: '#663399',
  scss: '#C6538C',
  vue: '#41B883',
  svelte: '#FF3E00',
  nix: '#7E7EFF',
  lua: '#000080',
  dart: '#00B4AB',
  elixir: '#6E4A7E',
  haskell: '#5E5086',
  scala: '#C22D40',
  hcl: '#844FBA',
  makefile: '#427819',
  yaml: '#CB171E',
  markdown: '#083FA1',
}

export function languageDotColor(language: string | null | undefined): string {
  if (!language) return '#8B8D98'
  return LANGUAGE_COLORS[language.trim().toLowerCase()] ?? '#8B8D98'
}
