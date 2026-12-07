"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

export default function GroupNotificationsPage({ params }) {
  const { id: groupId } = params;

  const [items, setItems] = useState([]);

  useEffect(() => {
    loadNotifications();
  }, []);

  const loadNotifications = async () => {
    const { data } = await supabase
      .from("notifications")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false });

    setItems(data || []);
  };

  return (
    <ModuleShell
      eyebrow="Notifications"
      title="Group Notifications"
      description="Messages broadcast to this group."
    >
      <ModuleCard>
        {items.map((n) => (
          <div
            key={n.id}
            className="mb-4 rounded-2xl border border-panel bg-panel-inset p-4 last:mb-0"
          >
            <p className="font-semibold text-heading">{n.title}</p>
            <p className="text-content-muted">{n.message}</p>
            <p className="mt-2 text-xs text-content-faint">{n.created_at}</p>
          </div>
        ))}

        {items.length === 0 && (
          <p className="text-content-subtle">No notifications for this group.</p>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
