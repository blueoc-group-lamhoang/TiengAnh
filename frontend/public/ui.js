const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh"
});

export function formatDateTime(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : "—";
}

/** One line for a submission's result: a score, a band, or where it stands. */
export function resultText(row) {
  if (row.score !== null && row.score !== undefined) return row.score + "/" + row.total;
  if (row.band !== null && row.band !== undefined) return "Band " + Number(row.band).toFixed(1);
  return row.kind === "vocabulary" ? "Submitted" : "Awaiting teacher review";
}
