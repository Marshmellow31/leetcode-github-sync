export interface LanguageMeta {
  extension: string;
  displayName: string;
}

const LANGUAGE_MAP: Record<string, LanguageMeta> = {
  cpp: { extension: 'cpp', displayName: 'C++' },
  'c++': { extension: 'cpp', displayName: 'C++' },
  java: { extension: 'java', displayName: 'Java' },
  python: { extension: 'py', displayName: 'Python' },
  python3: { extension: 'py', displayName: 'Python3' },
  c: { extension: 'c', displayName: 'C' },
  csharp: { extension: 'cs', displayName: 'C#' },
  'c#': { extension: 'cs', displayName: 'C#' },
  javascript: { extension: 'js', displayName: 'JavaScript' },
  typescript: { extension: 'ts', displayName: 'TypeScript' },
  php: { extension: 'php', displayName: 'PHP' },
  swift: { extension: 'swift', displayName: 'Swift' },
  kotlin: { extension: 'kt', displayName: 'Kotlin' },
  dart: { extension: 'dart', displayName: 'Dart' },
  golang: { extension: 'go', displayName: 'Go' },
  go: { extension: 'go', displayName: 'Go' },
  ruby: { extension: 'rb', displayName: 'Ruby' },
  scala: { extension: 'scala', displayName: 'Scala' },
  rust: { extension: 'rs', displayName: 'Rust' },
  racket: { extension: 'rkt', displayName: 'Racket' },
  erlang: { extension: 'erl', displayName: 'Erlang' },
  elixir: { extension: 'ex', displayName: 'Elixir' },
  mysql: { extension: 'sql', displayName: 'MySQL' },
  mssql: { extension: 'sql', displayName: 'MS SQL Server' },
  oraclesql: { extension: 'sql', displayName: 'Oracle' },
  postgresql: { extension: 'sql', displayName: 'PostgreSQL' },
  bash: { extension: 'sh', displayName: 'Bash' },
  pandas: { extension: 'py', displayName: 'Pandas' },
};

export function getLanguageMeta(lang: string): LanguageMeta {
  const normalized = lang.trim().toLowerCase();
  return LANGUAGE_MAP[normalized] ?? {
    extension: normalized.replace(/[^a-z0-9]/g, '') || 'txt',
    displayName: lang,
  };
}
