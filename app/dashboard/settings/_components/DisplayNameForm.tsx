import { ui } from "@/app/dashboard/_components/ModuleShell";
import { updateOwnDisplayNameAction } from "@/app/dashboard/settings/actions";

type DisplayNameFormProps = {
  initialName: string;
  email: string;
};

export default function DisplayNameForm({
  initialName,
  email,
}: DisplayNameFormProps) {
  return (
    <form action={updateOwnDisplayNameAction} className="space-y-5">
      <div className="grid gap-6 md:grid-cols-2">
        <label className="block">
          <span className={ui.label}>Name</span>
          <input
            name="full_name"
            type="text"
            required
            minLength={2}
            maxLength={120}
            defaultValue={initialName}
            placeholder="Your full name"
            autoComplete="name"
            className={ui.input}
          />
          <span className="mt-2 block text-sm text-content-subtle">
            Shown in Manager Workspace. Do not use your email here.
          </span>
        </label>

        <div className="rounded-2xl border border-panel bg-panel-inset p-4">
          <p className="text-sm text-content-muted">Email</p>
          <p className="mt-2 text-lg font-semibold text-heading">{email}</p>
          <p className="mt-2 text-sm text-content-subtle">
            Email is used for sign-in and cannot be changed here.
          </p>
        </div>
      </div>

      <button type="submit" className={ui.btnPrimary}>
        Save display name
      </button>
    </form>
  );
}
