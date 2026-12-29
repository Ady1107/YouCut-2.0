import React from 'react';
import { Button } from './Button';
import { YouTubeIcon, InstagramIcon, FacebookIcon } from './Icons';

export interface WrongPlatformBannerProps {
  detectedPlatform: 'YouTube' | 'Instagram' | 'Facebook';
  currentPlatform?: 'YouTube' | 'Instagram' | 'Facebook';
  onSwitch: () => void;
  onDismiss: () => void;
}

export const WrongPlatformBanner: React.FC<WrongPlatformBannerProps> = ({
  detectedPlatform,
  currentPlatform = 'YouTube',
  onSwitch,
  onDismiss
}) => {
  const iconStyle =
    detectedPlatform === 'Instagram'
      ? 'bg-[var(--accent-instagram-tint)] text-[var(--accent-instagram-tint-text)]'
      : detectedPlatform === 'Facebook'
        ? 'bg-[var(--accent-facebook-tint)] text-[var(--accent-facebook-tint-text)]'
        : 'bg-[var(--accent-youtube-tint)] text-[var(--accent-youtube-tint-text)]';

  return (
    <div
      role="alert"
      className="w-full p-3 px-4 rounded-[14px] bg-card border border-border-strong flex flex-wrap items-center justify-between gap-3 shadow-sm"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-8 h-8 rounded-[10px] flex items-center justify-center flex-none ${iconStyle}`}>
          {detectedPlatform === 'Instagram' ? (
            <InstagramIcon size={18} />
          ) : detectedPlatform === 'Facebook' ? (
            <FacebookIcon size={18} />
          ) : (
            <YouTubeIcon size={18} />
          )}
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground">
            {detectedPlatform} link detected
          </div>
          <div className="text-[11px] text-foreground-muted">
            You are currently on the {currentPlatform} tab. Would you like to switch to {detectedPlatform}?
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-none">
        <Button
          variant="secondary"
          size="sm"
          onClick={onDismiss}
          className="text-xs px-3"
        >
          Dismiss
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={onSwitch}
          className="text-xs px-4 font-bold"
        >
          Switch to {detectedPlatform}
        </Button>
      </div>
    </div>
  );
};

export const PlaylistNoticeBanner: React.FC<{ onDismiss?: () => void }> = ({ onDismiss }) => {
  return (
    <div
      role="status"
      className="w-full p-2.5 px-4 rounded-[12px] bg-[#2A2315] border border-[#52411F] flex items-center justify-between gap-3 text-xs text-[#F2C94C]"
    >
      <div className="flex items-center gap-2 font-medium">
        <span className="w-1.5 h-1.5 rounded-full bg-[#F2C94C]" />
        <span>Playlists aren't supported yet. Clipping this video only.</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-[11px] underline opacity-80 hover:opacity-100"
        >
          Got it
        </button>
      )}
    </div>
  );
};
