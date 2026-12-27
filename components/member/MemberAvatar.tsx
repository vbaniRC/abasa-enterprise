/* eslint-disable @next/next/no-img-element */

type MemberAvatarProps = {
  firstName: string;
  lastName: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const sizeClasses = {
  sm: "h-10 w-10 text-xs",
  md: "h-16 w-16 text-lg",
  lg: "h-24 w-24 text-2xl",
};

const sizePixels = {
  sm: 40,
  md: 64,
  lg: 96,
};

function initials(firstName: string, lastName: string) {
  const first = firstName.trim().charAt(0);
  const last = lastName.trim().charAt(0);
  const value = `${first}${last}`.toUpperCase();
  return value || "?";
}

export function MemberAvatar({
  firstName,
  lastName,
  photoUrl,
  size = "sm",
  className = "",
}: MemberAvatarProps) {
  const label = `${firstName} ${lastName}`.trim() || "Member";

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={`Photo of ${label}`}
        width={sizePixels[size]}
        height={sizePixels[size]}
        className={`shrink-0 rounded-2xl object-cover ${sizeClasses[size]} ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-2xl bg-accent/10 font-semibold text-accent-strong ${sizeClasses[size]} ${className}`}
    >
      {initials(firstName, lastName)}
    </div>
  );
}
