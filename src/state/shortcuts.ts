import { nextDotScene } from '../visualizer/dotScenes';
import { nextVisualizerId, VISUALIZERS } from '../visualizer/registry';
import { usePlayer } from './player';

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
}

/** In-app keyboard shortcuts (media keys are handled by the media session). */
export function startShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const s = usePlayer.getState();

    if (e.key === 'Escape') {
      if (s.editingId) s.openEditor(null);
      else if (s.fullscreen) void window.onyx.window.setFullScreen(false);
      else if (s.immersive) s.setImmersive(false);
      else if (isTypingTarget(e.target)) (e.target as HTMLElement).blur();
      return;
    }

    if (isTypingTarget(e.target)) return;
    // While the editor is open it owns the keyboard apart from Escape.
    if (s.editingId) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      document.querySelector<HTMLInputElement>('[data-onyx-search]')?.focus();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    switch (e.key) {
      case ' ':
        e.preventDefault();
        s.toggle();
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (e.shiftKey) s.next();
        else s.seekBy(5);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (e.shiftKey) s.previous();
        else s.seekBy(-5);
        break;
      case 'ArrowUp':
        e.preventDefault();
        s.setVolume(s.volume + 0.05);
        break;
      case 'ArrowDown':
        e.preventDefault();
        s.setVolume(s.volume - 0.05);
        break;
      case 'm':
      case 'M':
        s.toggleMute();
        break;
      case 's':
      case 'S':
        s.toggleShuffle();
        break;
      case 'r':
      case 'R':
        s.cycleRepeat();
        break;
      case 'b':
      case 'B':
        s.setSidebar(!s.sidebarVisible);
        break;
      case 'c':
      case 'C':
        if (s.visualizerId === 'dots') s.toggleDotColor();
        else s.toggleColorMode();
        break;
      case 'l':
      case 'L':
        // Jump to the big cover view, or flip its layout when already there.
        if (s.visualizerId !== 'lyrics') {
          s.setVisualizer('lyrics');
          s.setLyricsCoverLayout(true);
        } else {
          s.setLyricsCoverLayout(!s.lyricsCoverLayout);
        }
        break;
      case '[':
      case ']':
        if (s.visualizerId === 'dots') s.setDotScene(nextDotScene(s.dotScene, e.key === ']' ? 1 : -1));
        break;
      case 'e':
      case 'E':
        if (s.currentId) s.openEditor(s.currentId);
        break;
      case 'i':
      case 'I':
        s.setImmersive(!s.immersive);
        break;
      case 'v':
      case 'V':
        s.setVisualizer(nextVisualizerId(s.visualizerId, e.shiftKey ? -1 : 1));
        break;
      case 'f':
      case 'F':
        void window.onyx.window.setFullScreen(!s.fullscreen);
        break;
      default: {
        // Number keys jump straight to a visualizer.
        const n = Number(e.key);
        if (Number.isInteger(n) && n >= 1 && n <= VISUALIZERS.length) {
          s.setVisualizer(VISUALIZERS[n - 1].id);
        }
      }
    }
  };

  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
