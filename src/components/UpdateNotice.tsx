import { useEffect, useState } from 'react';
import type { UpdateStatus } from '@shared/types';
import './updatenotice.css';

/**
 * A downloaded update waits for the user rather than restarting mid-track.
 * Nothing is shown until there is something to act on.
 */
export function UpdateNotice(): JSX.Element | null {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    void window.onyx.getUpdateStatus().then(setStatus);
    return window.onyx.onUpdateStatus((next) => {
      setStatus(next);
      if (next.state === 'ready') setDismissed(false);
    });
  }, []);

  if (status.state !== 'ready' || dismissed) return null;

  return (
    <div className="update-notice" role="status">
      <span className="micro update-label">Update ready</span>
      <p>
        ONYX {status.version ? `${status.version} ` : ''}is downloaded. Restart to finish installing.
      </p>
      <div className="update-actions">
        <button className="update-btn micro" onClick={() => setDismissed(true)} disabled={installing}>
          Later
        </button>
        <button
          className="update-btn micro is-primary"
          disabled={installing}
          onClick={() => {
            setInstalling(true);
            void window.onyx.installUpdate();
          }}
        >
          {installing ? 'Restarting' : 'Restart now'}
        </button>
      </div>
    </div>
  );
}
