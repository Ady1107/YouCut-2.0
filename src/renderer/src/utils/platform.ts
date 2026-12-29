import React from 'react';
import { YouTubeIcon, InstagramIcon, FacebookIcon } from '../components/Icons';
import type { ChipVariant } from '../components/Chip';

export type PlatformId = 'youtube' | 'instagram' | 'facebook';
export type PlatformFilter = 'all' | PlatformId;

export interface PlatformStyleConfig {
  id: PlatformId;
  label: string;
  chipVariant: ChipVariant;
  bg: string;
  text: string;
  border: string;
  hoverBorder: string;
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
}

export const PLATFORM_STYLES: Record<PlatformId, PlatformStyleConfig> = {
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    chipVariant: 'platform-youtube',
    bg: 'bg-[var(--accent-youtube-tint)]',
    text: 'text-[var(--accent-youtube-tint-text)]',
    border: 'border-[var(--accent-youtube)]/35',
    hoverBorder: 'hover:border-[var(--accent-youtube)]/50',
    icon: YouTubeIcon
  },
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    chipVariant: 'platform-instagram',
    bg: 'bg-[var(--accent-instagram-tint)]',
    text: 'text-[var(--accent-instagram-tint-text)]',
    border: 'border-[var(--accent-instagram)]/35',
    hoverBorder: 'hover:border-[var(--accent-instagram)]/50',
    icon: InstagramIcon
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook',
    chipVariant: 'platform-facebook',
    bg: 'bg-[var(--accent-facebook-tint)]',
    text: 'text-[var(--accent-facebook-tint-text)]',
    border: 'border-[var(--accent-facebook)]/35',
    hoverBorder: 'hover:border-[var(--accent-facebook)]/50',
    icon: FacebookIcon
  }
};

export function normalizePlatform(platform?: string): PlatformId {
  const lower = (platform || '').toLowerCase();
  if (lower.includes('instagram')) return 'instagram';
  if (lower.includes('facebook')) return 'facebook';
  return 'youtube';
}

export function getPlatformStyle(platform?: string): PlatformStyleConfig {
  return PLATFORM_STYLES[normalizePlatform(platform)];
}
