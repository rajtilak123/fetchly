'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Lock, Upload, X } from 'lucide-react';
import {
  Button,
  FieldLabel,
  Input,
  Notice,
  Panel,
  Select,
  Textarea,
} from '@/components/ui/primitives';
import { CATEGORY_LABELS } from '@/lib/utils';

interface ReportItemFormProps {
  type: 'lost' | 'found';
}

export function ReportItemForm({ type }: ReportItemFormProps) {
  const router = useRouter();
  const isFound = type === 'found';

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('electronics');
  const [locationText, setLocationText] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [brand, setBrand] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');
  const [secondaryColor, setSecondaryColor] = useState('');
  const [featuresText, setFeaturesText] = useState('');
  const [description, setDescription] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);

    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (file.type && !allowedTypes.has(file.type)) {
      setError('Unsupported file format. Please choose a JPEG, PNG, or WebP image.');
      return;
    }

    if (file.size > 4 * 1024 * 1024) {
      setError('Image must be 4 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/uploads', { method: 'POST', body: formData });
      const data = (await res.json()) as {
        imagePath?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.imagePath) {
        setError(data.error?.message ?? 'Image upload failed.');
        return;
      }
      setImagePath(data.imagePath);
      setImageName(file.name);
    } catch {
      setError('Network error while uploading image.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (isFound && privateNotes.trim().length < 10) {
      setError('Found item reports require at least 10 characters of private verification details.');
      return;
    }

    setSubmitting(true);
    try {
      const features = featuresText
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean)
        .slice(0, 10);

      const res = await fetch('/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type,
          title,
          description,
          category,
          brand: brand.trim() || null,
          primary_color: primaryColor.trim() || null,
          secondary_color: secondaryColor.trim() || null,
          distinguishing_features: features,
          location_text: locationText,
          event_date: eventDate,
          image_path: imagePath,
          private_notes: privateNotes.trim() || null,
        }),
      });

      const data = (await res.json()) as {
        item?: { id: string };
        error?: { message?: string };
      };

      if (!res.ok || !data.item?.id) {
        setError(data.error?.message ?? 'Failed to submit report.');
        return;
      }

      router.push(`/items/${data.item.id}`);
      router.refresh();
    } catch {
      setError('Network error while submitting report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <Notice tone="danger" title="Could not save report">
          {error}
        </Notice>
      )}

      {isFound && (
        <Notice tone="sage" title="Privacy protection active">
          Your uploaded photograph and private verification notes remain hidden from claimants.
          Fetchly uses encrypted private notes solely to generate 3 salted-hash ownership questions.
        </Notice>
      )}

      <Panel className="p-6">
        <h2 className="font-display text-base font-semibold">1. Item Summary & Context</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="title" required>
              Item Title
            </FieldLabel>
            <Input
              id="title"
              required
              minLength={3}
              maxLength={120}
              placeholder={
                isFound
                  ? 'e.g., Black Sony Wireless Earbuds Charging Case'
                  : 'e.g., Matte Black Sony Wireless Earbuds Case'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="category" required>
              Category
            </FieldLabel>
            <Select
              id="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <FieldLabel htmlFor="event_date" required>
              {isFound ? 'Date Found' : 'Date Lost'}
            </FieldLabel>
            <Input
              id="event_date"
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
            />
          </div>

          <div className="sm:col-span-2">
            <FieldLabel htmlFor="location_text" required>
              General Location / Venue
            </FieldLabel>
            <Input
              id="location_text"
              required
              minLength={2}
              maxLength={160}
              placeholder="e.g., Central Library 2nd Floor Study Area"
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
            />
          </div>
        </div>
      </Panel>

      <Panel className="p-6">
        <h2 className="font-display text-base font-semibold">2. Visible Attributes & Photo</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <FieldLabel htmlFor="brand">Brand</FieldLabel>
            <Input
              id="brand"
              maxLength={60}
              placeholder="e.g., Sony"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="primary_color">Primary Color</FieldLabel>
            <Input
              id="primary_color"
              maxLength={40}
              placeholder="e.g., black"
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="secondary_color">Secondary Color</FieldLabel>
            <Input
              id="secondary_color"
              maxLength={40}
              placeholder="e.g., silver"
              value={secondaryColor}
              onChange={(e) => setSecondaryColor(e.target.value)}
            />
          </div>

          <div className="sm:col-span-3">
            <FieldLabel htmlFor="features">
              Non-Secret Visible Features (comma-separated)
            </FieldLabel>
            <Input
              id="features"
              placeholder="e.g., matte finish, corner scuff, fabric strap"
              value={featuresText}
              onChange={(e) => setFeaturesText(e.target.value)}
            />
          </div>

          <div className="sm:col-span-3">
            <FieldLabel htmlFor="description" required>
              General Public Description
            </FieldLabel>
            <Textarea
              id="description"
              required
              minLength={10}
              maxLength={2000}
              rows={3}
              placeholder={
                isFound
                  ? 'Describe general exterior appearance only. Put hidden contents/engravings in Private Verification Details below.'
                  : 'Describe appearance, scratches, stickers, or context when lost.'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="sm:col-span-3">
            <FieldLabel htmlFor="image_upload">
              Item Photograph (JPEG, PNG, or WebP, max 4 MB)
            </FieldLabel>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 rounded-md border border-dashed border-[#D9D0C1] bg-[#F5F1E8]/50 p-4">
              <label
                htmlFor="image_upload"
                className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 py-2 text-xs font-medium text-[#20201D] hover:bg-[#F5F1E8] focus-within:ring-2 focus-within:ring-[#CD441A] focus-within:ring-offset-2"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {uploading ? 'Uploading...' : imagePath ? 'Replace photo' : 'Choose photo'}
                <input
                  id="image_upload"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  disabled={uploading}
                  className="sr-only"
                />
              </label>
              {imagePath ? (
                <div className="flex items-center gap-2 text-xs text-[#20201D]">
                  <CheckCircle2 className="h-4 w-4 text-[#20201D]" aria-hidden="true" />
                  <span>Uploaded privately: {imageName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setImagePath(null);
                      setImageName(null);
                    }}
                    aria-label="Remove uploaded image"
                    className="rounded p-1 hover:bg-[#D9D0C1]/50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <span className="text-xs text-[#20201D]/60">
                  Stored in private Supabase Storage with zero permanent public URLs.
                </span>
              )}
            </div>
          </div>
        </div>
      </Panel>

      <Panel className="p-6">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold">
            3. Private Verification Details {isFound ? '(Required)' : '(Optional)'}
          </h2>
        </div>
        <p className="mt-1 text-xs text-[#20201D]/70">
          {isFound
            ? 'Encrypted with AES-256-GCM at rest. Describe specific non-visible traits (e.g., sticker inside lid, card issuer names, lock-screen text, last 3 serial digits).'
            : 'Optional personal notes to help you remember hidden ownership traits if a match is found.'}
        </p>
        <div className="mt-3">
          <FieldLabel htmlFor="private_notes" required={isFound}>
            Private Ownership Notes
          </FieldLabel>
          <Textarea
            id="private_notes"
            required={isFound}
            minLength={isFound ? 10 : undefined}
            maxLength={1000}
            rows={3}
            placeholder="e.g., Corgi sticker inside top lid, blue replacement ear tips, 7X9 etched on bottom."
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
          />
        </div>
      </Panel>

      <div className="flex items-center justify-end gap-3">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="lg" disabled={submitting || uploading}>
          {submitting
            ? 'Saving & Running Deterministic Match...'
            : isFound
              ? 'Submit Found Report'
              : 'Submit Lost Report'}
        </Button>
      </div>
    </form>
  );
}
