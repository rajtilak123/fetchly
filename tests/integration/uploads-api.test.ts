import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRateLimitsForTest } from '@/lib/rate-limit';

const mockGetUser = vi.fn();
const mockUpload = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    storage: {
      from: () => ({
        upload: mockUpload,
      }),
    },
  })),
}));

import { POST as uploadImage } from '@/app/api/uploads/route';

describe('POST /api/uploads security checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitsForTest();
    process.env.FETCHLY_DEMO_MODE = 'false';
    mockGetUser.mockResolvedValue({
      data: { user: { id: '2a1b3c4d-1111-4222-8333-444455556666' } },
      error: null,
    });
    mockUpload.mockResolvedValue({ error: null });
  });

  it('rejects .exe spoofed as .jpg via magic-byte inspection', async () => {
    const exeBytes = Buffer.from('4D5A90000300000004000000FFFF', 'hex');
    const file = new File([exeBytes], 'spoofed.jpg', { type: 'image/jpeg' });
    const form = new FormData();
    form.append('file', file);

    const req = new NextRequest('http://localhost:3000/api/uploads', {
      method: 'POST',
      body: form,
    });
    const res = await uploadImage(req);
    expect(res.status).toBe(400);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('rejects files larger than 4 MB', async () => {
    const oversized = Buffer.alloc(4 * 1024 * 1024 + 10);
    oversized[0] = 0xff;
    oversized[1] = 0xd8;
    oversized[2] = 0xff;
    const file = new File([oversized], 'large.jpg', { type: 'image/jpeg' });
    const form = new FormData();
    form.append('file', file);

    const req = new NextRequest('http://localhost:3000/api/uploads', {
      method: 'POST',
      body: form,
    });
    const res = await uploadImage(req);
    expect(res.status).toBe(400);
  });

  it('accepts valid JPEG magic bytes and uploads to user-scoped private path', async () => {
    const jpegBytes = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const file = new File([jpegBytes], 'photo.jpg', { type: 'image/jpeg' });
    const form = new FormData();
    form.append('file', file);

    const req = new NextRequest('http://localhost:3000/api/uploads', {
      method: 'POST',
      body: form,
    });
    const res = await uploadImage(req);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { imagePath: string; mimeType: string };
    expect(body.imagePath.startsWith('2a1b3c4d-1111-4222-8333-444455556666/')).toBe(true);
    expect(body.mimeType).toBe('image/jpeg');
  });
});
