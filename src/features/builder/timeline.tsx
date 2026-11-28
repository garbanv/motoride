"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVerticalIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WaypointGlyph, WaypointTypeBadge } from "@/components/routes/waypoint-badge";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import { STOP_CATEGORY_LABEL, type DraftWaypoint } from "@/lib/routing/waypoints";
import type { ComputedRoute } from "@/lib/routing/types";
import { cn } from "@/lib/utils";
import { useBuilder } from "./store";

/** Ordered list of all points. Drag to reorder, tap to edit, one-tap VIA⇄STOP for middle points. */
export function Timeline({ route, units }: { route: ComputedRoute | null; units: Units }) {
  const waypoints = useBuilder((s) => s.waypoints);
  const selectedId = useBuilder((s) => s.selectedId);
  const { reorder } = useBuilder.getState();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = waypoints.findIndex((w) => w.id === e.active.id);
    const to = waypoints.findIndex((w) => w.id === e.over!.id);
    reorder(from, to);
  };

  if (waypoints.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Start by tapping the map or searching.</p>
        <p className="mt-1">
          The first point is your start, the second your destination. After that, points you add become
          <span className="text-via"> via points</span> (ride through) — switch any of them to a
          <span className="text-stop"> stop</span> where you actually want to halt.
        </p>
      </div>
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={waypoints.map((w) => w.id)} strategy={verticalListSortingStrategy}>
        <ol className="grid gap-1.5" aria-label="Route points">
          {waypoints.map((w, i) => (
            <TimelineItem
              key={w.id}
              wp={w}
              index={i}
              selected={w.id === selectedId}
              leg={route?.legs[i - 1] ?? null}
              units={units}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function TimelineItem({
  wp,
  index,
  selected,
  leg,
  units,
}: {
  wp: DraftWaypoint;
  index: number;
  selected: boolean;
  leg: { distanceM: number; durationS: number } | null;
  units: Units;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: wp.id });
  const { select, removePoint, setKind } = useBuilder.getState();
  const isMiddle = wp.type === "VIA" || wp.type === "STOP";
  const isStop = wp.type === "STOP";

  return (
    <li
      ref={setNodeRef}
      data-waypoint-type={wp.type}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group flex items-stretch gap-1 rounded-xl border bg-card transition-colors",
        isStop && "border-stop/40 bg-stop/5",
        selected && "ring-2 ring-primary",
        isDragging && "z-10 shadow-xl",
      )}
    >
      <button
        type="button"
        aria-label={`Reorder ${wp.name || `point ${index + 1}`}`}
        className="flex w-7 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVerticalIcon className="size-4" />
      </button>

      <button type="button" onClick={() => select(wp.id)} className="flex min-w-0 flex-1 items-start gap-2.5 py-2.5 text-left">
        <span
          className={cn(
            "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 font-display text-xs font-bold",
            isStop ? "border-stop" : wp.type === "VIA" ? "border-via" : "border-foreground/60",
          )}
        >
          {index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-medium">{wp.name || defaultName(wp.type)}</span>
            <WaypointTypeBadge type={wp.type} />
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {leg && (
              <span>
                +{formatDistance(leg.distanceM, units)} · {formatDuration(leg.durationS)}
              </span>
            )}
            {isStop && (
              <span className="inline-flex items-center gap-1">
                <WaypointGlyph type="STOP" className="size-3" />
                {wp.category ? STOP_CATEGORY_LABEL[wp.category] : "Stop"}
                {wp.stopDurationS ? ` · ${formatDuration(wp.stopDurationS)}` : ""}
              </span>
            )}
          </span>
          {wp.notes && <span className="mt-1 line-clamp-1 block text-xs">{wp.notes}</span>}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-0.5 pr-1.5">
        {isMiddle && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("px-2 text-xs font-semibold", isStop ? "text-via" : "text-stop")}
            onClick={() => setKind(wp.id, isStop ? "VIA" : "STOP")}
            aria-label={isStop ? `Make ${wp.name || "this point"} a via point` : `Make ${wp.name || "this point"} a stop`}
            title={isStop ? "Ride through instead" : "Stop here"}
          >
            {isStop ? "→ Via" : "→ Stop"}
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${wp.name || `point ${index + 1}`}`} onClick={() => removePoint(wp.id)}>
          <Trash2Icon className="size-4" />
        </Button>
      </div>
    </li>
  );
}

/** Placeholder when a point has no name yet (the sequence badge already shows the number). */
export function defaultName(type: DraftWaypoint["type"]) {
  return type === "START" ? "Start" : type === "DESTINATION" ? "Destination" : type === "STOP" ? "Stop" : "Via point";
}
