"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function NotificationsPage() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    loadNotifications();
  }, []);

  const loadNotifications = async () => {
    const { data } = await supabase
      .from("notifications")
      .select("*, groups(name), members(first_name, last_name)")
      .order("created_at", { ascending: false });

    setItems(data || []);
  };

  return (
    <ModuleShell
      eyebrow="Notifications"
      title="Notifications"
      description="Review sent messages and compose new ones."
      action={
        <Link href="/notifications/send" className={ui.btnPrimary}>
          Send Notification
        </Link>
      }
    >
      <ModuleCard>
        <div className="space-y-4">
          {items.map((n) => (
            <div
              key={n.id}
              className="rounded-2xl border border-panel bg-panel-inset p-4"
            >
              <p className="font-semibold text-heading">{n.title}</p>
              <p className="text-content-muted">{n.message}</p>

              <p className="mt-2 text-sm text-content-subtle">
                {n.group_id && <>Group: {n.groups?.name}</>}
                {n.member_id && (
                  <>
                    Member: {n.members?.first_name} {n.members?.last_name}
                  </>
                )}
                {!n.group_id && !n.member_id && <>All members</>}
              </p>

              <p className="mt-1 text-xs text-content-faint">{n.created_at}</p>
            </div>
          ))}

          {items.length === 0 && (
            <p className="text-content-subtle">No notifications found.</p>
          )}
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}