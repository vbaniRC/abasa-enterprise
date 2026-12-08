"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpTrayIcon,
  CheckCircleIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  removeMemberPhotoAction,
  uploadMemberPhotoAction,
} from "@/app/dashboard/members/_lib/photo-actions";
import { MemberAvatar } from "@/components/member/MemberAvatar";

type MemberPhotoUploadProps = {
  memberId: number;
  firstName: string;
  lastName: string;
  initialPhotoUrl?: string | null;
  canManagePhotos: boolean;
};

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

export function MemberPhotoUpload({
  memberId,
  firstName,
  lastName,
  initialPhotoUrl = null,
  canManagePhotos,
}: MemberPhotoUploadProps) {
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

    setError(null);
    setMessage(null);

    const validationError = validateClientFile(file);

    if (validationError) {
      setError(validationError);
      return;
    }

    if (!file) {
      return;
    }

    const formData = new FormData();
    formData.set("file", file);

    setIsSaving(true);

    try {
      const result = await uploadMemberPhotoAction(memberId, formData);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setPhotoUrlOverride(result.photoUrl ?? null);
      setFile(null);
      setMessage(result.message);
      router.refresh();
    } catch {
      setError(
        "Unable to upload the photo. If the file is large, try a smaller JPEG, PNG, or WebP under 5 MB."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRemove() {
    if (isSaving) {
      return;
    }

    const confirmed = window.confirm("Remove this member photo?");

    if (!confirmed) {
      return;
    }

    setError(null);
    setMessage(null);
    setIsSaving(true);

    try {
      const result = await removeMemberPhotoAction(memberId);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setPhotoUrlOverride(null);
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
    <div className="grid gap-6 lg:grid-cols-[12rem_1fr]">
      <div className="rounded-3xl border border-panel bg-panel-inset p-5">
        <MemberAvatar
          firstName={firstName}
          lastName={lastName}
          photoUrl={displayUrl}
          size="lg"
          className="mx-auto"
        />
        <p className="mt-4 text-center text-sm text-content-subtle">
          {photoUrl || previewUrl ? "Current photo preview" : "No photo yet"}
        </p>
      </div>

      {canManagePhotos ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <label
            htmlFor={`member-photo-${memberId}`}
            className="flex cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed border-panel-strong bg-panel-inset px-6 py-10 text-center transition hover:border-accent/60 hover:bg-accent/10"
          >
            <ArrowUpTrayIcon className="h-9 w-9 text-accent-strong" />
            <span className="mt-3 text-base font-semibold text-heading">
              {photoUrl ? "Replace member photo" : "Upload member photo"}
            </span>
            <span className="mt-2 text-sm text-content-subtle">
              JPEG, PNG, or WebP up to 5 MB.
            </span>
            <input
              id={`member-photo-${memberId}`}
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

          {file ? (
            <p className="text-sm text-content-muted">
              Selected:{" "}
              <span className="font-medium text-heading">{file.name}</span>
            </p>
          ) : null}

          {message ? (
            <div className="flex items-center gap-2 rounded-2xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success">
              <CheckCircleIcon className="h-5 w-5" />
              {message}
            </div>
          ) : null}

          {error ? (
            <div className="rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
              {error}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={isSaving || !file}
              className={`${ui.btnPrimary} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {isSaving
                ? "Saving..."
                : photoUrl
                  ? "Save replacement"
                  : "Save photo"}
            </button>
            {photoUrl ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  void handleRemove();
                }}
                className={`${ui.btnDanger} disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <TrashIcon className="h-4 w-4" />
                Remove photo
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="rounded-3xl border border-panel bg-panel-inset p-6 text-sm text-content-muted">
          Photo management is limited to club owners and admins.
        </div>
      )}
    </div>
  );
}
