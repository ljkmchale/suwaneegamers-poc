export function groupWarcraftActivitiesByZone<Activity, Zone extends string>(
  activities: readonly Activity[],
  getZone: (activity: Activity) => Zone,
) {
  const groups = new Map<Zone, Activity[]>();
  for (const activity of activities) {
    const zone = getZone(activity);
    const group = groups.get(zone);
    if (group) group.push(activity);
    else groups.set(zone, [activity]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, "en"));
}
