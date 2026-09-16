export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatCount(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** "FLAC · 44.1 kHz · 1067 kbps" for the title bar readout. */
export function formatTechnical(format: string, sampleRate: number | null, bitrate: number | null): string {
  const parts = [format?.toUpperCase()].filter(Boolean) as string[];
  if (sampleRate) parts.push(`${(sampleRate / 1000).toFixed(1)} kHz`);
  if (bitrate) parts.push(`${bitrate} kbps`);
  return parts.join(' · ');
}
