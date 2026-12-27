"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpTrayIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  removeCoachPhotoAction,
  uploadCoachPhotoAction,
} from "@/app/dashboard/coaches/_lib/coach-photo-actions";
import { MemberAvatar } from "@/components/member/MemberAvatar";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

export function CoachPhotoUpload({
  coachId,
  firstName,
  lastName,
  initialPhotoUrl = null,
  photoSource,
  canManagePhotos,
  compact = false,
}: {
  coachId: string;
  firstName: string;
  lastName: string;
  initialPhotoUrl?: string | null;
  photoSource: "coach" | "member" | "none";
  canManagePhotos: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [photoUrlOverride, setPhotoUrlOverride] = useState<string | null | undefined>(
    undefined
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const photoUrl =
    photoUrlOverride === undefined ? initialPhotoUrl ?? null : photoUrlOverride;
  const previewUrl = useMemo(
    () => (file ? URL.createObjectURL(file) : null),
    [file]
  );
  const displayUrl = previewUrl ?? photoUrl;

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  function validateClientFile(nextFile: File | null) {
    if (!nextFile) {
      return "Choose a photo file first.";
    }
    if (!ACCEPTED_TYPES.includes(nextFile.type)) {
      return "Only JPEG, PNG, or WebP images are allowed.";
    }
    if (nextFile.size <= 0 || nextFile.size > MAX_BYTES) {
      return "Image must be 5 MB or smaller.";
    }
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    const validationError = validateClientFile(file);
    if (validationError || !file) {
      setError(validationError);
      return;
    }
    const formData = new FormData();
    formData.set("file", file);
    setIsSaving(true);
    setError(null);
    try {
      const result = await uploadCoachPhotoAction(coachId, formData);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setPhotoUrlOverride(result.photoUrl ?? null);
      setFile(null);
      setMessage(result.message);
      router.refresh();
    } catch {
      setError("Unable to upload the photo. Try a smaller JPEG, PNG, or WebP under 5 MB.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRemove() {
    if (isSaving) {
      return;
    }
    if (!window.confirm("Remove this coach photo? A linked member photo will stay unchanged.")) {
      return;
    }
    setIsSaving(true);
    try {
      const result = await removeCoachPhotoAction(coachId);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setPhotoUrlOverride(undefined);
      setFile(null);
      setMessage(result.message);
      router.refresh();
    } catch {
      setError("Unable to remove the photo. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className={compact ? "space-y-4" : "grid gap-6 lg:grid-cols-[12rem_1fr]"}>
      {compact && !previewUrl ? null : (
        <div className="rounded-3xl border border-panel bg-panel-inset p-5">
          <MemberAvatar
            firstName={firstName}
            lastName={lastName}
            photoUrl={displayUrl}
            size="lg"
            className="mx-auto"
          />
          <p className="mt-4 text-center text-sm text-content-subtle">
            {previewUrl
              ? `Selected photo: ${file?.name ?? "new image"}`
              : photoSource === "member"
                ? "Showing the linked member photo"
                : photoUrl
                  ? "Current coach photo"
                  : "No photo yet"}
          </p>
        </div>
      )}
      {canManagePhotos ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <label
            htmlFor={`coach-photo-${coachId}`}
            className="flex cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed border-panel-strong bg-panel-inset px-6 py-10 text-center transition hover:border-accent/60 hover:bg-accent/10"
          >
            <ArrowUpTrayIcon className="h-9 w-9 text-accent-strong" />
            <span className="mt-3 text-base font-semibold text-heading">
              {photoSource === "coach" ? "Replace coach photo" : "Upload coach photo"}
            </span>
            <span className="mt-2 text-sm text-content-subtle">
              {file
                ? `Selected file: ${file.name}`
                : "JPEG, PNG, or WebP up to 5 MB. This does not change a linked member photo."}
            </span>
            <input
              id={`coach-photo-${coachId}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={isSaving}
              onChange={(event) => {
                const nextFile = event.target.files?.[0] ?? null;
                setError(null);
                setMessage(null);
                const validationError = validateClientFile(nextFile);
                if (validationError && nextFile) {
                  setError(validationError);
                  setFile(null);
                  return;
                }
                setFile(nextFile);
              }}
            />
          </label>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          {message ? <p className="text-sm text-content-muted">{message}</p> : null}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={ui.btnPrimary} disabled={isSaving || !file}>
              Save photo
            </button>
            {photoSource === "coach" ? (
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={isSaving}
                onClick={() => void handleRemove()}
              >
                <TrashIcon className="h-5 w-5" />
                Remove coach photo
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}
