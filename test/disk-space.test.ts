import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import {
  LOW_DISK_ABSOLUTE_BYTES,
  LOW_DISK_BUFFER_BYTES,
  evaluateDiskSpace,
  getFreeDiskSpaceBytes,
  checkDiskSpaceForTarget
} from '../src/main/download/diskSpace';

describe('diskSpace helpers', () => {
  it('returns low=false when freeBytes is null or invalid', () => {
    const resNull = evaluateDiskSpace(null, 500_000_000);
    expect(resNull.low).toBe(false);
    expect(resNull.freeBytes).toBeNull();
    expect(resNull.message).toBe('');

    const resNaN = evaluateDiskSpace(Number.NaN, 0);
    expect(resNaN.low).toBe(false);
    expect(resNaN.message).toBe('');
  });

  it('flags low disk space below the 1 GB absolute floor', () => {
    const res = evaluateDiskSpace(LOW_DISK_ABSOLUTE_BYTES - 1024, 0);
    expect(res.low).toBe(true);
    expect(res.requiredBytes).toBe(LOW_DISK_ABSOLUTE_BYTES);
    expect(res.message).toContain('Low disk space');
  });

  it('does not flag at exactly the 1 GB absolute floor when no estimate is given', () => {
    const res = evaluateDiskSpace(LOW_DISK_ABSOLUTE_BYTES, 0);
    expect(res.low).toBe(false);
    expect(res.message).toBe('');
  });

  it('flags low disk space when freeBytes is below estimated size plus buffer', () => {
    const estimated = 1_400_000_000;
    const res = evaluateDiskSpace(1_500_000_000, estimated);
    expect(res.low).toBe(true);
    expect(res.requiredBytes).toBe(estimated + LOW_DISK_BUFFER_BYTES);
    expect(res.message).toContain('estimated need');
  });

  it('returns low=false when plenty of disk space is available', () => {
    const res = evaluateDiskSpace(5_000_000_000, 1_000_000_000);
    expect(res.low).toBe(false);
    expect(res.message).toBe('');
  });

  it('walks up non-existent subdirectories to read free disk space', () => {
    const missingChild = path.join(os.tmpdir(), 'youcut-nonexistent-dir-check', 'nested', 'leaf');
    const free = getFreeDiskSpaceBytes(missingChild);
    expect(free).not.toBeNull();
    expect(free as number).toBeGreaterThan(0);

    const check = checkDiskSpaceForTarget(missingChild, 1024);
    expect(check.freeBytes).toBeGreaterThan(0);
    expect(typeof check.low).toBe('boolean');
  });
});
