import React, { useState, useEffect, useRef } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { UrlBar } from '../components/UrlBar';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { SegmentedToggle } from '../components/SegmentedToggle';
import { Field } from '../components/Field';
import { WrongPlatformBanner } from '../components/WrongPlatformBanner';
import { formatHumanDuration } from '../utils/time';
import { sanitizeFilename } from '../utils/filename';
import { formatBytes } from '../../../shared/format';
import { estimateFacebookFileSizeBytes, isFacebookUrl } from '../../../shared/facebook';
import type { FacebookMediaInfo } from '../../../shared/types';
import {
  FacebookIcon,
  DownloadIcon,
  MusicIcon,
  ChevronDownIcon,
  RefreshCwIcon,
  ExternalLinkIcon
} from '../components/Icons';

const AUDIO_QUALITIES = [
  '320 kbps (High)',
  '256 kbps (Medium)',
  '192 kbps',
  '128 kbps (Standard)'
];

function formatCompactCount(n?: number): string | null {
  if (typeof n !== 'number' || !isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export const FacebookRoute: React.FC = () => {
  const { currentRoute, params, navigate, setStatus, showToast } = useNavigation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const qualityDropdownRef = useRef<HTMLDivElement>(null);

  // Mode and format state
  const [mediaType, setMediaType] = useState<'video' | 'audio'>('video');
  const [selectedFormat, setSelectedFormat] = useState<string>('MP4');
  const [selectedResolution, setSelectedResolution] = useState<string>('Best available');
  const [fileName, setFileName] = useState('');
  const [saveFolder, setSaveFolder] = useState('C:\\Users\\User\\Downloads\\YouCut\\Facebook');

  // Video data & fetch state
  const [currentUrl, setCurrentUrl] = useState(params.url || '');
  const [videoInfo, setVideoInfo] = useState<FacebookMediaInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [wrongPlatform, setWrongPlatform] = useState<'YouTube' | 'Instagram' | null>(null);
  const [isQualityDropdownOpen, setIsQualityDropdownOpen] = useState(false);
  const [duplicateRecord, setDuplicateRecord] = useState<any | null>(null);

  const isVideoLoaded = Boolean(videoInfo);

  // Auto-pause preview video when leaving the Facebook tab
  useEffect(() => {
    if (currentRoute !== 'facebook' && videoRef.current && !videoRef.current.paused) {
      try {
        videoRef.current.pause();
      } catch {}
    }
  }, [currentRoute]);

  // Close quality dropdown on outside click
  useEffect(() => {
    if (!isQualityDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (qualityDropdownRef.current && !qualityDropdownRef.current.contains(e.target as Node)) {
        setIsQualityDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isQualityDropdownOpen]);

  // Load Facebook default save folder
  useEffect(() => {
    if (typeof window !== 'undefined' && window.api?.getDefaultDownloadDir) {
      window.api
        .getDefaultDownloadDir('Facebook')
        .then((dir) => {
          if (dir) setSaveFolder(dir);
        })
        .catch(() => {});
    }
  }, []);

  // Sync URL from route navigation (e.g., Home quick-paste or UrlBar auto-route)
  useEffect(() => {
    if (params.url) {
      setCurrentUrl(params.url);
      detectOtherPlatform(params.url);
    }
  }, [params.url]);

  // Duplicate check against History
  useEffect(() => {
    if (!videoInfo || !currentUrl || !window.api?.checkHistoryDuplicate) {
      setDuplicateRecord(null);
      return;
    }
    let active = true;
    window.api
      .checkHistoryDuplicate(currentUrl, selectedFormat, true)
      .then((match) => {
        if (active) setDuplicateRecord(match || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [videoInfo, currentUrl, selectedFormat]);

  const detectOtherPlatform = (url: string) => {
    const trimmed = url.trim().toLowerCase();
    if (trimmed.includes('youtube.com') || trimmed.includes('youtu.be')) {
      setWrongPlatform('YouTube');
    } else if (trimmed.includes('instagram.com') || trimmed.includes('instagr.am')) {
      setWrongPlatform('Instagram');
    } else {
      setWrongPlatform(null);
    }
  };

  const getVideoQualityOptions = (): string[] => {
    const raw = videoInfo?.availableResolutions?.length
      ? videoInfo.availableResolutions
      : ['1080p', '720p', '480p', '360p'];
    const bestLabel = `Best available · ${raw[0]}`;
    return [bestLabel, ...raw];
  };

  const handleMediaTypeChange = (type: 'video' | 'audio') => {
    setMediaType(type);
    setIsQualityDropdownOpen(false);
    if (type === 'video') {
      setSelectedFormat('MP4');
      const top = videoInfo?.availableResolutions?.[0] || '1080p';
      setSelectedResolution(`Best available · ${top}`);
    } else {
      setSelectedFormat('MP3');
      setSelectedResolution(AUDIO_QUALITIES[0]);
    }
  };

  const handleFetchInfo = async (urlToFetch?: string) => {
    const targetUrl = (urlToFetch || currentUrl).trim();
    if (!targetUrl) {
      showToast('Please enter a Facebook video or Reel URL', 'info');
      return;
    }

    setCurrentUrl(targetUrl);
    detectOtherPlatform(targetUrl);
    if (!isFacebookUrl(targetUrl)) {
      const lower = targetUrl.toLowerCase();
      if (
        lower.includes('youtube.com') ||
        lower.includes('youtu.be') ||
        lower.includes('instagram.com') ||
        lower.includes('instagr.am')
      ) {
        return;
      }
      setFetchError(
        'Please paste a valid Facebook link (e.g. https://www.facebook.com/watch?v=... or https://www.facebook.com/reel/...).'
      );
      showToast('Invalid Facebook URL', 'error');
      return;
    }

    setIsLoading(true);
    setFetchError(null);
    setPreviewFailed(false);
    setStatus({ state: 'fetching', text: 'Fetching video' });

    try {
      if (window.api && typeof window.api.fetchFacebookInfo === 'function') {
        const data = await window.api.fetchFacebookInfo(targetUrl);
        setVideoInfo(data);
        setFileName(sanitizeFilename(data.title, 55));
        if (mediaType === 'video') {
          const top = data.availableResolutions?.[0] || '1080p';
          setSelectedResolution(`Best available · ${top}`);
        }
        setStatus({ state: 'ready', text: 'Ready to clip' });
        showToast(`Loaded: ${data.title}`, 'success');
      } else {
        showToast('Facebook fetcher is not available. Please restart the app.', 'error');
      }
    } catch (err: any) {
      const msg =
        err?.message?.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '') ||
        'Failed to fetch Facebook video';
      setFetchError(msg);
      setStatus({ state: 'ready', text: 'Ready to clip' });
      showToast(msg, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const enqueueVideo = async (opts?: {
    overrideMode?: 'video' | 'audio';
    overrideFormat?: string;
    overrideQuality?: string;
    jumpToQueue?: boolean;
  }) => {
    if (!videoInfo) return;
    const mode = opts?.overrideMode || mediaType;
    const format = (opts?.overrideFormat || selectedFormat).toUpperCase();
    const quality = opts?.overrideQuality || selectedResolution;

    const item = {
      id: Math.random().toString(36).substring(2, 9),
      title: videoInfo.title,
      url: videoInfo.webpageUrl || currentUrl,
      platform: 'facebook' as const,
      format,
      quality,
      mode,
      isFullVideo: true,
      clip: null,
      saveFolder,
      outputDir: saveFolder,
      fileName: fileName.trim() || sanitizeFilename(videoInfo.title, 55),
      thumbnail: videoInfo.thumbnail,
      duration: videoInfo.duration
    };

    if (window.api?.addToQueue) {
      try {
        await window.api.addToQueue(item);
        if (opts?.jumpToQueue !== false) {
          navigate('queue');
        } else {
          showToast(`Added "${videoInfo.title}" (${format}) to queue`, 'success');
        }
      } catch (err: any) {
        const msg =
          err?.message?.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '') ||
          'Could not add video to queue';
        showToast(msg, 'error');
      }
    } else {
      showToast('Queue API not available. Please restart the app.', 'error');
    }
  };

  const handleBrowseFolder = async () => {
    if (window.api?.openDirectoryDialog) {
      const selected = await window.api.openDirectoryDialog(saveFolder);
      if (selected) {
        setSaveFolder(selected);
        window.api
          .patchSettings?.({
            downloads: {
              lastFolderByPlatform: { Facebook: selected }
            }
          })
          .catch(() => {});
        showToast(`Save folder updated: ${selected}`, 'success');
      }
    } else {
      showToast('Native directory selector is not available', 'error');
    }
  };

  const estimatedBytes = videoInfo
    ? estimateFacebookFileSizeBytes(
        videoInfo.duration,
        mediaType,
        selectedResolution,
        videoInfo.sizeByResolution
      )
    : 0;

  const estimatedLabel = estimatedBytes > 0 ? formatBytes(estimatedBytes) : '—';
  const qualityOptions = mediaType === 'video' ? getVideoQualityOptions() : AUDIO_QUALITIES;
  const viewsText = formatCompactCount(videoInfo?.viewCount);
  const likesText = formatCompactCount(videoInfo?.likeCount);

  return (
    <div className="flex-1 flex flex-col gap-2.5 px-5 py-3.5 overflow-y-auto max-w-[1300px] mx-auto w-full box-border">
      {/* Top Mode Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2.5">
          <div className="h-9 px-3.5 rounded-[12px] bg-[var(--accent-facebook-tint)] text-[var(--accent-facebook-tint-text)] border border-[var(--accent-facebook)]/25 flex items-center gap-2 text-xs font-semibold">
            <FacebookIcon size={15} />
            <span>Video Downloader</span>
          </div>
          <button
            type="button"
            data-testid="fb-audio-only-toggle"
            aria-pressed={mediaType === 'audio'}
            onClick={() => handleMediaTypeChange(mediaType === 'audio' ? 'video' : 'audio')}
            className={`h-9 px-3.5 rounded-[12px] border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              mediaType === 'audio'
                ? 'border-accent bg-[var(--accent-tint)] text-[var(--accent-tint-text)] shadow-sm'
                : 'border-border-strong bg-surface text-foreground-subtle hover:text-foreground hover:border-border-muted'
            }`}
          >
            <MusicIcon size={14} />
            <span>Audio only</span>
          </button>
        </div>
        <span className="text-xs text-foreground-muted hidden sm:inline">
          Paste a public Facebook video, Watch, or Reel link to download video or extract audio.
        </span>
      </div>

      {/* Top URL Bar */}
      <UrlBar
        platform="Facebook"
        initialUrl={currentUrl}
        onFetch={handleFetchInfo}
        isLoading={isLoading}
      />

      {/* Wrong Platform Banner */}
      {wrongPlatform && (
        <WrongPlatformBanner
          detectedPlatform={wrongPlatform}
          currentPlatform="Facebook"
          onSwitch={() => navigate(wrongPlatform.toLowerCase() as any, { url: currentUrl })}
          onDismiss={() => setWrongPlatform(null)}
        />
      )}

      {/* Main 2-Column Responsive Grid (matches Instagram & YouTube layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_304px] xl:grid-cols-[minmax(0,1fr)_328px] gap-4 items-start min-w-0">
        {/* Left Column: Video / Reel Preview Card */}
        <div className="flex flex-col gap-4 min-w-0">
          <Card className="flex flex-col bg-card border-border p-4 gap-3 min-w-0">
            {/* Preview Header Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-surface text-foreground-subtle text-xs font-semibold">
                  Preview
                </span>
                <span className="px-2.5 py-1 rounded-full bg-surface text-foreground-muted text-xs font-mono tabular-nums">
                  {videoInfo
                    ? `${videoInfo.isReel ? 'Reel · 9:16' : 'Watch · 16:9'}${
                        videoInfo.availableResolutions?.[0] ? ` · ${videoInfo.availableResolutions[0]}` : ''
                      }${videoInfo.durationFormatted ? ` · ${videoInfo.durationFormatted}` : ''}`
                    : 'Waiting for video'}
                </span>
                {mediaType === 'audio' && (
                  <span className="px-2.5 py-1 rounded-full bg-accent-tint text-accent-tintText text-xs font-semibold flex items-center gap-1">
                    <MusicIcon size={12} />
                    <span>Audio mode</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground-muted">
                  {videoInfo?.previewUrl && !previewFailed ? 'Live preview' : videoInfo ? 'Ready' : 'Idle'}
                </span>
                <div className={`w-2 h-2 rounded-full ${videoInfo ? 'bg-status-success' : 'bg-foreground-muted'}`} />
              </div>
            </div>

            {/* Viewport Frame */}
            <div className="relative min-h-[300px] sm:min-h-[360px] lg:min-h-[410px] w-full rounded-[14px] bg-inset border border-border flex flex-col items-center justify-center overflow-hidden p-3">
              {isLoading ? (
                <div className="flex flex-col items-center gap-3 text-center p-6">
                  <div className="w-10 h-10 border-2 border-accent border-t-transparent rounded-full animate-spin" />
                  <div className="text-sm font-semibold text-foreground">Fetching video details...</div>
                  <div className="text-xs text-foreground-muted">
                    Extracting available resolutions and audio stream
                  </div>
                </div>
              ) : fetchError ? (
                <div className="flex flex-col items-center gap-3 text-center p-6 max-w-md">
                  <div className="w-10 h-10 rounded-full bg-status-dangerTint text-status-danger flex items-center justify-center font-bold text-base">
                    !
                  </div>
                  <div className="text-sm font-semibold text-foreground">Could not load Facebook video</div>
                  <div className="text-xs text-foreground-muted leading-relaxed">{fetchError}</div>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleFetchInfo()}
                      className="flex items-center gap-2"
                    >
                      <RefreshCwIcon size={14} />
                      <span>Retry fetch</span>
                    </Button>
                  </div>
                </div>
              ) : videoInfo ? (
                <div className="w-full flex flex-col items-center justify-center gap-3">
                  {videoInfo.previewUrl && !previewFailed ? (
                    <div
                      className={`relative flex items-center justify-center rounded-[12px] overflow-hidden bg-black shadow-lg ${
                        videoInfo.isVertical
                          ? 'w-full max-w-[240px] aspect-[9/16] max-h-[400px]'
                          : 'w-full aspect-video max-h-[390px]'
                      }`}
                    >
                      <video
                        ref={videoRef}
                        src={videoInfo.previewUrl}
                        poster={videoInfo.thumbnail || undefined}
                        controls
                        playsInline
                        preload="metadata"
                        onError={() => setPreviewFailed(true)}
                        className="w-full h-full object-contain bg-black"
                      />
                    </div>
                  ) : (
                    <div
                      className={`relative flex items-center justify-center rounded-[12px] overflow-hidden bg-surface border border-border-strong shadow-lg ${
                        videoInfo.isVertical
                          ? 'w-full max-w-[232px] aspect-[9/16] max-h-[390px]'
                          : 'w-full aspect-video max-h-[380px]'
                      }`}
                    >
                      {videoInfo.thumbnail ? (
                        <img
                          src={videoInfo.thumbnail}
                          alt={videoInfo.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-foreground-muted p-6">
                          <FacebookIcon size={36} />
                          <span className="text-xs">Preview thumbnail unavailable</span>
                        </div>
                      )}
                      {videoInfo.durationFormatted && (
                        <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[11px] font-mono tabular-nums">
                          {videoInfo.durationFormatted}
                        </span>
                      )}
                    </div>
                  )}

                  {videoInfo.webpageUrl && (
                    <a
                      href={videoInfo.webpageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-foreground-muted hover:text-accent transition-colors"
                    >
                      <ExternalLinkIcon size={13} />
                      <span>Open on Facebook</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center p-6 max-w-sm">
                  <div className="w-14 h-14 rounded-[18px] bg-[var(--accent-facebook-tint)] border border-[var(--accent-facebook)]/25 flex items-center justify-center text-[var(--accent-facebook-tint-text)]">
                    <FacebookIcon size={28} strokeWidth={2.2} />
                  </div>
                  <div className="text-sm font-semibold text-foreground">No Video Loaded</div>
                  <div className="text-xs text-foreground-muted leading-relaxed">
                    Paste a Facebook Watch, public video, or Reel link above and click{' '}
                    <span className="text-foreground font-semibold">Fetch info</span> to choose quality or download audio only.
                  </div>
                  <div className="px-3 py-1.5 rounded-full bg-surface border border-border text-[11px] font-mono text-foreground-subtle">
                    facebook.com/watch?v=... · fb.watch/...
                  </div>
                </div>
              )}
            </div>

            {/* Footer Metadata Strip when loaded */}
            {videoInfo && (
              <div className="flex flex-col gap-1.5 pt-1 border-t border-divider">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground-muted">
                  <div className="flex items-center gap-2 min-w-0">
                    <Chip variant="platform-facebook">Facebook</Chip>
                    <span className="font-semibold text-foreground truncate">{videoInfo.uploader}</span>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums text-[11.5px]">
                    {viewsText && <span>{viewsText} views</span>}
                    {likesText && <span>{likesText} likes</span>}
                    {videoInfo.duration > 0 && <span>{formatHumanDuration(videoInfo.duration)}</span>}
                  </div>
                </div>
                {videoInfo.caption && (
                  <p className="text-xs text-foreground-subtle line-clamp-2 leading-relaxed">
                    {videoInfo.caption}
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* Right Column: Info + Quality/Format + Save + Actions */}
        <div className="flex flex-col gap-2.5 min-w-0">
          {/* Info Card */}
          <Card className="flex flex-col bg-card border-border p-3 gap-0.5 min-w-0">
            <div className="flex items-center justify-between">
              <span className={`text-xs font-semibold ${videoInfo ? 'text-status-success' : 'text-foreground-muted'}`}>
                {videoInfo
                  ? `${videoInfo.isReel ? 'Reel' : 'Video'} found${videoInfo.duration > 0 ? ` · ${formatHumanDuration(videoInfo.duration)}` : ''}`
                  : 'Ready'}
              </span>
            </div>
            <h3 className="font-display font-semibold text-sm text-foreground line-clamp-2">
              {videoInfo ? videoInfo.title : 'No video loaded'}
            </h3>
            <p className="text-xs text-foreground-muted truncate">
              {videoInfo
                ? `${videoInfo.uploader} · Facebook`
                : 'Paste a Watch, video, or Reel link to inspect available qualities.'}
            </p>
          </Card>

          {/* Quality and Format Card */}
          <Card className="flex flex-col bg-card border-border p-3 gap-2 min-w-0">
            <h3 className="font-display font-semibold text-[15px] text-foreground leading-none">
              Quality and format
            </h3>

            {/* Segmented Toggle: Video | Audio only */}
            <SegmentedToggle
              fullWidth
              value={mediaType}
              onChange={(val) => handleMediaTypeChange(val as 'video' | 'audio')}
              options={[
                { value: 'video', label: 'Video' },
                { value: 'audio', label: 'Audio only' }
              ]}
            />

            {/* Quality Select Dropdown */}
            <div className="relative" ref={qualityDropdownRef}>
              <div className="text-xs font-medium text-foreground-muted mb-1.5">
                {mediaType === 'audio' ? 'Audio quality' : 'Quality'}
              </div>
              <button
                type="button"
                data-testid="fb-quality-trigger"
                disabled={!isVideoLoaded}
                onClick={() => setIsQualityDropdownOpen(!isQualityDropdownOpen)}
                className="w-full h-9 rounded-[12px] border border-border-strong bg-inset px-3 flex items-center justify-between text-[13px] text-foreground select-none disabled:opacity-40 cursor-pointer"
              >
                <span className="truncate">{selectedResolution}</span>
                <ChevronDownIcon
                  size={16}
                  className={`text-foreground-muted flex-none transition-transform ${
                    isQualityDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isQualityDropdownOpen && isVideoLoaded && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-border-strong rounded-[12px] shadow-xl z-30 p-1 flex flex-col gap-0.5 max-h-60 overflow-y-auto">
                  {qualityOptions.map((res) => {
                    const est = videoInfo
                      ? estimateFacebookFileSizeBytes(
                          videoInfo.duration,
                          mediaType,
                          res,
                          videoInfo.sizeByResolution
                        )
                      : 0;
                    const isActive = selectedResolution === res;
                    return (
                      <button
                        key={res}
                        type="button"
                        onClick={() => {
                          setSelectedResolution(res);
                          setIsQualityDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 text-xs rounded-[8px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-accent-tint text-accent-tintText font-semibold'
                            : 'hover:bg-surface text-foreground-subtle hover:text-foreground'
                        }`}
                      >
                        <span className="truncate">{res}</span>
                        {est > 0 && (
                          <span className="font-mono text-[11px] opacity-80 flex-none tabular-nums">
                            ≈ {formatBytes(est)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Format Chips */}
            <div>
              <div className="text-xs font-medium text-foreground-muted mb-1.5">
                Output format
              </div>
              {mediaType === 'video' ? (
                <div className="grid grid-cols-2 gap-2">
                  {['MP4', 'MOV'].map((fmt) => (
                    <Chip
                      key={fmt}
                      variant="format"
                      selected={selectedFormat === fmt}
                      onClick={() => setSelectedFormat(fmt)}
                    >
                      {fmt}
                    </Chip>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {['MP3', 'M4A', 'WAV'].map((fmt) => (
                    <Chip
                      key={fmt}
                      variant="format"
                      selected={selectedFormat === fmt}
                      onClick={() => setSelectedFormat(fmt)}
                    >
                      {fmt}
                    </Chip>
                  ))}
                </div>
              )}
            </div>

            {mediaType === 'audio' && (
              <div className="text-[11px] text-foreground-muted bg-inset border border-border rounded-[10px] px-3 py-2 flex items-center gap-2">
                <MusicIcon size={13} className="text-accent flex-none" />
                <span>Extracts video audio directly with FFmpeg.</span>
              </div>
            )}
          </Card>

          {/* Save Card */}
          <Card className="flex flex-col bg-card border-border p-3 gap-2 min-w-0">
            <h3 className="font-display font-semibold text-[15px] text-foreground leading-none">
              Save
            </h3>

            <Field
              label="File name"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="facebook_video"
              suffix={<span className="text-xs font-mono text-foreground-muted">.{selectedFormat.toLowerCase()}</span>}
            />

            <div>
              <div className="text-xs font-medium text-foreground-muted mb-1.5">
                Folder
              </div>
              <div className="flex items-center gap-2">
                <div
                  title={saveFolder}
                  className="flex-1 min-w-0 h-9 rounded-[10px] border border-border-strong bg-inset px-3 flex items-center text-[12px] text-foreground-subtle font-mono select-text"
                >
                  <span className="truncate">{saveFolder}</span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleBrowseFolder}
                  className="h-9 px-3.5 rounded-[10px] flex-none"
                >
                  Browse
                </Button>
              </div>
            </div>
          </Card>

          {/* Summary Line */}
          <div className="flex items-center justify-between px-1 text-xs select-none tabular-nums">
            <span className="text-foreground-subtle font-medium truncate">
              {mediaType === 'audio'
                ? `Audio only · ${selectedFormat}`
                : `Full ${videoInfo?.isReel ? 'reel' : 'video'} · ${selectedFormat}`}
            </span>
            <span className="text-foreground-muted font-mono flex-none">≈ {estimatedLabel}</span>
          </div>

          {/* Duplicate Download Notice */}
          {duplicateRecord && (
            <div className="p-2.5 rounded-[12px] border border-border bg-card flex flex-col gap-1 text-[11px]">
              <span className="text-foreground-muted">
                You already downloaded this video ({duplicateRecord.format} · {duplicateRecord.durationFormatted})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.api?.openFolder(duplicateRecord.filePath)}
                  className="text-accent-tintText hover:underline font-medium cursor-pointer"
                >
                  Open in folder
                </button>
                <span className="text-foreground-muted">·</span>
                <button
                  type="button"
                  onClick={() => enqueueVideo({ jumpToQueue: true })}
                  className="text-foreground hover:underline font-medium cursor-pointer"
                >
                  Download again
                </button>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <Button
                variant="secondary"
                size="lg"
                disabled={!isVideoLoaded}
                onClick={() => enqueueVideo({ jumpToQueue: false })}
                className="h-11 px-3.5 rounded-[14px] text-[13.5px] flex-none"
              >
                Add to queue
              </Button>

              <Button
                variant="primary"
                size="lg"
                disabled={!isVideoLoaded}
                onClick={() => enqueueVideo({ jumpToQueue: true })}
                className="h-11 px-4 rounded-[14px] flex-1 flex items-center justify-center gap-2 text-[14px] font-bold"
              >
                {mediaType === 'audio' ? (
                  <>
                    <MusicIcon size={17} strokeWidth={2.4} />
                    <span>Download audio</span>
                  </>
                ) : (
                  <>
                    <DownloadIcon size={17} strokeWidth={2.4} />
                    <span>{videoInfo?.isReel ? 'Download reel' : 'Download video'}</span>
                  </>
                )}
              </Button>
            </div>

            {mediaType === 'video' && (
              <Button
                variant="secondary"
                size="md"
                disabled={!isVideoLoaded}
                onClick={() =>
                  enqueueVideo({
                    overrideMode: 'audio',
                    overrideFormat: 'MP3',
                    overrideQuality: AUDIO_QUALITIES[0],
                    jumpToQueue: true
                  })
                }
                className="w-full h-9 rounded-[12px] flex items-center justify-center gap-2 text-xs font-semibold"
              >
                <MusicIcon size={15} />
                <span>Download audio only (MP3)</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
