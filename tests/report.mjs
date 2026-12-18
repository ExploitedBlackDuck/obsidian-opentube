export default async function* report(events) {
  const results = [];
  for await (const {type, data} of events) {
    if (!["test:pass", "test:fail"].includes(type) || data.details.type === "suite") continue;
    results.push({name: data.name, status: type.slice(5), durationMs: data.details.duration_ms,
      error: data.details.error?.message, skipped: data.skip, todo: data.todo});
  }
  yield JSON.stringify(results, null, 2) + "\n";
}
